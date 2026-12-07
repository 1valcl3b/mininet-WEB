import net from "node:net";

import HttpError from "@/errors/HttpError.ts";

/*
 * Cliente do agente root (scripts/mininet_agent.py). O backend nunca roda sudo:
 * tudo que precisa de root vai por este socket Unix, acessível só ao usuário que iniciou o agente.
 */

export const agentSocketPath = process.env.MININET_WEB_AGENT_SOCKET ?? "/run/mininet-web/agent.sock";
const AGENT_HINT = "Inicie o backend com 'npm run dev' (que sobe o agente) ou rode 'npm run agent' em outro terminal; com Docker, rode 'npm run agent' no host antes do 'docker compose up'.";

function agentError(error: NodeJS.ErrnoException): HttpError {
  if (error.code === "ENOENT" || error.code === "ECONNREFUSED") {
    return new HttpError(`O agente root do Mininet-WEB não está rodando. ${AGENT_HINT}`, 503);
  }
  if (error.code === "EACCES") {
    return new HttpError("Sem permissão para falar com o agente root: ele foi iniciado por outro usuário?", 503);
  }
  return new HttpError(`Falha ao contatar o agente root: ${error.message}`, 502);
}

/** Abre uma conexão e envia a linha de cabeçalho que define o tipo de pedido. */
export function openAgentConnection(header: Record<string, unknown>): Promise<net.Socket> {
  return new Promise((resolve, reject) => {
    const socket = net.createConnection(agentSocketPath);
    const onError = (error: NodeJS.ErrnoException) => reject(agentError(error));
    socket.once("error", onError);
    socket.once("connect", () => {
      socket.off("error", onError);
      socket.write(`${JSON.stringify(header)}\n`);
      resolve(socket);
    });
  });
}

/** Entrega cada linha JSON recebida (usado na conexão "run"). */
export function onJsonLines(socket: net.Socket, listener: (message: Record<string, unknown>) => void): void {
  let pending = "";
  socket.setEncoding("utf8");
  socket.on("data", (chunk: string) => {
    const lines = (pending + chunk).split("\n");
    pending = lines.pop() ?? "";
    for (const line of lines) {
      if (!line.trim()) continue;
      try {
        const message = JSON.parse(line) as unknown;
        if (typeof message === "object" && message !== null) listener(message as Record<string, unknown>);
      } catch {
        // linha corrompida: ignora
      }
    }
  });
}

/**
 * Lê a primeira linha de resposta; o que vier depois dela já é fluxo cru (usado na conexão "terminal").
 */
export function readAgentReply(socket: net.Socket, timeoutMs = 10_000): Promise<{ reply: Record<string, unknown>; rest: Buffer }> {
  return new Promise((resolve, reject) => {
    let buffer = Buffer.alloc(0);
    const timer = setTimeout(() => finish(new HttpError("O agente root não respondeu.", 504)), timeoutMs);

    function finish(error: Error | null, result?: { reply: Record<string, unknown>; rest: Buffer }) {
      clearTimeout(timer);
      socket.off("data", onData);
      socket.off("close", onClose);
      socket.off("error", onClose);
      if (error) reject(error);
      else resolve(result!);
    }
    function onData(chunk: Buffer) {
      buffer = Buffer.concat([buffer, chunk]);
      const newline = buffer.indexOf(0x0a);
      if (newline === -1) return;
      socket.pause();
      try {
        const reply = JSON.parse(buffer.subarray(0, newline).toString("utf8")) as Record<string, unknown>;
        finish(null, { reply, rest: buffer.subarray(newline + 1) });
      } catch {
        finish(new HttpError("Resposta inválida do agente root.", 502));
      }
    }
    function onClose() {
      finish(new HttpError("O agente root fechou a conexão.", 502));
    }
    socket.on("data", onData);
    socket.once("close", onClose);
    socket.once("error", onClose);
  });
}
