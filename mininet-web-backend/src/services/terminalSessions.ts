import { randomBytes } from "node:crypto";
import type net from "node:net";

import type { WebSocket } from "ws";

import { openAgentConnection, readAgentReply } from "@/lib/agentClient.ts";
import { getRuntimeNode, onRuntimeStopped } from "@/services/topologyRuntime.ts";

const ticketTtlMs = 30_000;
const maxSessionsPerUser = 16;

const FRAME_DATA = 0;
const FRAME_RESIZE = 1;

/** Códigos de fechamento enviados ao navegador. */
export const TerminalClose = {
  normal: 1000,
  error: 1011,
  invalidTicket: 4001,
  nodeUnavailable: 4004,
  limit: 4029,
} as const;

interface Ticket {
  userId: string;
  nodeId: string;
  expiresAt: number;
}

interface Session {
  userId: string;
  socket: WebSocket;
  /** Conexão "terminal" com o agente root; null enquanto conecta. */
  agent: net.Socket | null;
  closed: boolean;
}

const tickets = new Map<string, Ticket>();
const sessions = new Set<Session>();

function pruneTickets(now = Date.now()): void {
  for (const [key, ticket] of tickets) {
    if (ticket.expiresAt <= now) tickets.delete(key);
  }
}

/**
 * Valida o pedido pela API REST autenticada e devolve um ticket de uso único,
 * já que o WebSocket do navegador não envia o cabeçalho Authorization.
 */
export function createTerminalTicket(userId: string, nodeId: string) {
  const node = getRuntimeNode(userId, nodeId);
  pruneTickets();
  const ticket = randomBytes(24).toString("base64url");
  tickets.set(ticket, { userId, nodeId, expiresAt: Date.now() + ticketTtlMs });
  return { ticket, node: { id: node.id, name: node.name, type: node.type }, expiresIn: ticketTtlMs / 1000 };
}

function frame(kind: number, payload: Buffer): Buffer {
  const header = Buffer.alloc(5);
  header.writeUInt8(kind, 0);
  header.writeUInt32BE(payload.length, 1);
  return Buffer.concat([header, payload]);
}

function closeSocket(socket: WebSocket, code: number, reason: string): void {
  if (socket.readyState === socket.OPEN || socket.readyState === socket.CONNECTING) {
    let text = reason;
    while (Buffer.byteLength(text) > 123) text = text.slice(0, -1);
    socket.close(code, text);
  }
}

function endSession(session: Session): void {
  if (session.closed) return;
  session.closed = true;
  sessions.delete(session);
  // Fechar a conexão encerra o pty_bridge no agente, que derruba o shell.
  session.agent?.end();
  setTimeout(() => session.agent?.destroy(), 2000).unref();
}

/** Traduz uma mensagem do xterm.js em quadro do pty_bridge. */
function toFrame(data: Buffer | ArrayBuffer | Buffer[], isBinary: boolean): Buffer | null {
  if (isBinary) return null;
  let message: unknown;
  try {
    message = JSON.parse(data.toString());
  } catch {
    return null;
  }
  if (typeof message !== "object" || message === null) return null;
  const { type } = message as { type?: unknown };
  if (type === "input" && typeof (message as { data?: unknown }).data === "string") {
    return frame(FRAME_DATA, Buffer.from((message as { data: string }).data, "utf8"));
  }
  if (type === "resize") {
    const { rows, cols } = message as { rows?: unknown; cols?: unknown };
    if (Number.isInteger(rows) && Number.isInteger(cols)) {
      const payload = Buffer.alloc(4);
      payload.writeUInt16BE(Math.min(Math.max(rows as number, 1), 500), 0);
      payload.writeUInt16BE(Math.min(Math.max(cols as number, 1), 1000), 2);
      return frame(FRAME_RESIZE, payload);
    }
  }
  return null;
}

export function attachTerminal(socket: WebSocket, ticketValue: string | null): void {
  pruneTickets();
  const ticket = ticketValue ? tickets.get(ticketValue) : undefined;
  if (ticketValue) tickets.delete(ticketValue);
  if (!ticket) {
    closeSocket(socket, TerminalClose.invalidTicket, "Ticket de terminal inválido ou expirado.");
    return;
  }

  let node;
  try {
    node = getRuntimeNode(ticket.userId, ticket.nodeId);
  } catch (error) {
    closeSocket(socket, TerminalClose.nodeUnavailable, (error as Error).message);
    return;
  }
  if ([...sessions].filter((item) => item.userId === ticket.userId).length >= maxSessionsPerUser) {
    closeSocket(socket, TerminalClose.limit, "Limite de terminais abertos atingido.");
    return;
  }

  const session: Session = { userId: ticket.userId, socket, agent: null, closed: false };
  sessions.add(session);
  // O navegador já manda o tamanho da tela ao abrir; guarda até o agente responder.
  const queued: Buffer[] = [];

  socket.on("message", (data, isBinary) => {
    const message = toFrame(data, isBinary);
    if (!message) return;
    if (session.agent) session.agent.write(message);
    else queued.push(message);
  });
  socket.once("close", () => endSession(session));

  void (async () => {
    let agent: net.Socket;
    try {
      agent = await openAgentConnection({ type: "terminal", pid: node.pid, name: node.name });
    } catch (error) {
      endSession(session);
      closeSocket(socket, TerminalClose.error, (error as Error).message);
      return;
    }
    if (session.closed) {
      agent.destroy();
      return;
    }
    agent.on("error", () => undefined);

    let rest: Buffer;
    try {
      const result = await readAgentReply(agent);
      if (result.reply.ok !== true) {
        agent.destroy();
        endSession(session);
        closeSocket(socket, TerminalClose.nodeUnavailable,
          typeof result.reply.message === "string" ? result.reply.message : "O agente recusou o terminal.");
        return;
      }
      rest = result.rest;
    } catch (error) {
      agent.destroy();
      endSession(session);
      closeSocket(socket, TerminalClose.error, (error as Error).message);
      return;
    }
    if (session.closed) {
      agent.destroy();
      return;
    }

    session.agent = agent;
    if (rest.length && socket.readyState === socket.OPEN) socket.send(rest, { binary: true });
    agent.on("data", (chunk: Buffer) => {
      if (socket.readyState === socket.OPEN) socket.send(chunk, { binary: true });
    });
    agent.once("close", () => {
      endSession(session);
      closeSocket(socket, TerminalClose.normal, "Terminal encerrado.");
    });
    for (const message of queued.splice(0)) agent.write(message);
    agent.resume();
  })();
}

/** Fecha todos os terminais: os shells ficariam presos no namespace depois do net.stop(). */
export function closeAllTerminals(): void {
  tickets.clear();
  for (const session of [...sessions]) {
    endSession(session);
    closeSocket(session.socket, TerminalClose.normal, "A topologia foi parada.");
  }
}

onRuntimeStopped(closeAllTerminals);
