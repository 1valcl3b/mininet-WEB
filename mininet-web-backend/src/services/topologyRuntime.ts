import { writeFile } from "node:fs/promises";
import type net from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";

import HttpError from "@/errors/HttpError.ts";
import type { Topology } from "@/schemas/topology.schema.ts";
import { type AddressPlan, planAddressing } from "@/services/addressing.ts";
import { onJsonLines, openAgentConnection } from "@/lib/agentClient.ts";
import { generateTopologyScript, mininetName, RUNTIME_READY_MARKER } from "@/services/topology.ts";

const backendDirectory = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const topologyFile = path.join(backendDirectory, "topo.py");
const outputLimit = 8000;
/** O agente dá 20 s ao net.stop() antes de forçar; avisamos um pouco depois disso. */
const stopWarningMs = 25_000;

export interface RuntimeNode {
  id: string;
  name: string;
  type: string;
  pid: number;
}

interface RuntimeState {
  phase: string;
  /** Conexão "run" com o agente root: enquanto aberta, a rede está no ar. */
  connection: net.Socket | null;
  output: string;
  outputLine: string;
  exitCode: number | null;
  stopTimer: NodeJS.Timeout | null;
  message: string;
  ownerId: string | null;
  projectId: string | null;
  topology: Topology | null;
  /** Endereços da rede em execução (os mesmos que foram para o topo.py). */
  plan: AddressPlan | null;
  nodes: Map<string, RuntimeNode>;
}

const runtime: RuntimeState = {
  phase: "stopped",
  connection: null,
  output: "",
  outputLine: "",
  exitCode: null,
  stopTimer: null,
  message: "",
  ownerId: null,
  projectId: null,
  topology: null,
  plan: null,
  nodes: new Map(),
};

const stopListeners = new Set<() => void>();

/** Chamado sempre que a rede deixa de estar disponível (parada, erro ou encerramento). */
export function onRuntimeStopped(listener: () => void): () => void {
  stopListeners.add(listener);
  return () => stopListeners.delete(listener);
}

function notifyStopped(): void {
  for (const listener of stopListeners) listener();
}

/** Lê a linha MININET_WEB_READY {"h1": 1234, ...} que o topo.py imprime após net.start(). */
function handleReadyLine(line: string): void {
  if (!line.startsWith(`${RUNTIME_READY_MARKER} `) || !runtime.topology) return;
  let pids: Record<string, unknown>;
  try {
    pids = JSON.parse(line.slice(RUNTIME_READY_MARKER.length + 1)) as Record<string, unknown>;
  } catch {
    return;
  }

  runtime.nodes = new Map();
  for (const node of runtime.topology.nodes) {
    const name = mininetName(node.id);
    const pid = pids[name];
    if (typeof pid === "number" && Number.isInteger(pid) && pid > 0) {
      runtime.nodes.set(node.id, { id: node.id, name, type: node.type, pid });
    }
  }
  if (runtime.phase === "starting") runtime.phase = "running";
}

function handleOutput(text: string): void {
  runtime.output = (runtime.output + text).slice(-outputLimit);
  const lines = (runtime.outputLine + text).split("\n");
  runtime.outputLine = lines.pop()!.slice(-outputLimit);
  for (const line of lines) handleReadyLine(line.trim());
}

function finishRun(): void {
  const wasProvisioned = runtime.nodes.size > 0;
  const requestedStop = runtime.phase === "stopping" || runtime.phase === "cleanup-needed";
  clearTimeout(runtime.stopTimer ?? undefined);
  runtime.stopTimer = null;
  runtime.connection = null;
  runtime.nodes = new Map();

  if (runtime.phase === "error") {
    // mensagem já definida por um evento "error" do agente
  } else if (runtime.exitCode === null) {
    runtime.phase = "error";
    runtime.message = "A conexão com o agente root caiu; a rede foi encerrada.";
  } else if (runtime.exitCode === 0 && (requestedStop || wasProvisioned)) {
    runtime.phase = "stopped";
  } else {
    runtime.phase = "error";
    runtime.message = wasProvisioned
      ? `O processo Mininet terminou com erro (código ${runtime.exitCode}).`
      : "O Mininet falhou antes de provisionar a rede. Veja a saída do processo.";
  }
  notifyStopped();
}

function attachRun(connection: net.Socket): void {
  runtime.connection = connection;
  onJsonLines(connection, (message) => {
    if (message.event === "output" && typeof message.data === "string") {
      handleOutput(message.data);
    } else if (message.event === "exit" && typeof message.code === "number") {
      runtime.exitCode = message.code;
    } else if (message.event === "error" && typeof message.message === "string") {
      runtime.phase = "error";
      runtime.message = message.message;
    }
  });
  connection.on("error", () => undefined);
  connection.once("close", finishRun);
}

export async function startTopology(topology: Topology, userId: string, projectId: string) {
  if (runtime.connection || ["starting", "running", "stopping"].includes(runtime.phase)) {
    throw new HttpError("Já existe uma topologia em execução ou iniciando.", 409);
  }

  const plan = planAddressing(topology);
  const script = generateTopologyScript(topology, plan);
  runtime.phase = "starting";
  runtime.ownerId = userId;
  runtime.projectId = projectId;
  runtime.topology = topology;
  runtime.plan = plan;
  runtime.output = "";
  runtime.outputLine = "";
  runtime.exitCode = null;
  runtime.message = "";
  runtime.nodes = new Map();
  try {
    await writeFile(topologyFile, script, { encoding: "utf8", mode: 0o644 });
    attachRun(await openAgentConnection({ type: "run", script: topologyFile }));
    return getRuntimeStatus(userId);
  } catch (error) {
    runtime.phase = "stopped";
    runtime.ownerId = null;
    runtime.projectId = null;
    runtime.topology = null;
    throw error;
  }
}

export async function stopTopology(userId: string, projectId: string) {
  if (runtime.ownerId !== userId || runtime.projectId !== projectId) {
    throw new HttpError("Você não pode interromper esta topologia.", 403);
  }
  if (!runtime.connection) return getRuntimeStatus(userId);

  runtime.phase = "stopping";
  notifyStopped();
  // Fechar nosso lado da conexão é o pedido de parada; o agente responde com "exit" e fecha.
  runtime.connection.end();
  clearTimeout(runtime.stopTimer ?? undefined);
  runtime.stopTimer = setTimeout(() => {
    if (runtime.connection) {
      runtime.phase = "cleanup-needed";
      runtime.message = "O Mininet está demorando para encerrar; acompanhe o terminal do agente.";
    }
  }, stopWarningMs);
  runtime.stopTimer.unref();
  return getRuntimeStatus(userId);
}

export function isProjectActive(projectId: string): boolean {
  return runtime.projectId === projectId && ["starting", "running", "stopping", "cleanup-needed"].includes(runtime.phase);
}

/** Nós e endereços da rede em execução do usuário (para o pingall). */
export function getRunningNetwork(userId: string): { nodes: RuntimeNode[]; plan: AddressPlan } {
  if (runtime.ownerId !== userId || runtime.phase !== "running" || !runtime.plan) {
    throw new HttpError("Inicie a topologia (Run > Start Topology) antes do Pingall.", 409);
  }
  return { nodes: [...runtime.nodes.values()], plan: runtime.plan };
}

/** Nó da rede em execução do usuário, para abrir um terminal nele. */
export function getRuntimeNode(userId: string, nodeId: string): RuntimeNode {
  if (runtime.ownerId !== userId || runtime.phase !== "running") {
    throw new HttpError("Não há uma topologia sua em execução.", 409);
  }
  const node = runtime.nodes.get(nodeId);
  if (!node) throw new HttpError("Este componente não faz parte da rede em execução.", 404);
  return node;
}

export function getRuntimeStatus(userId: string) {
  if (runtime.ownerId !== userId) {
    if (runtime.connection) return { status: "busy", message: "Outra sessão está usando o runtime Mininet." };
    return { status: "stopped", output: "", message: "", exitCode: null, projectId: null, nodes: [] };
  }
  return {
    status: runtime.phase,
    output: runtime.output,
    message: runtime.message,
    exitCode: runtime.exitCode,
    projectId: runtime.projectId,
    nodes: runtime.phase === "running"
      ? [...runtime.nodes.values()].map(({ id, name, type }) => ({ id, name, type }))
      : [],
  };
}

export function stopRuntimeOnShutdown(): void {
  notifyStopped();
  if (runtime.connection) {
    runtime.phase = "stopping";
    runtime.connection.end();
  }
}
