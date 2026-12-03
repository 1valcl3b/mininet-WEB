import { spawn, type ChildProcessByStdio } from "node:child_process";
import { writeFile } from "node:fs/promises";
import path from "node:path";
import type { Readable } from "node:stream";
import { fileURLToPath } from "node:url";

import HttpError from "../errors/HttpError.js";
import type { Topology } from "../schemas/topology.schema.js";
import { generateManagedPython } from "./topology.js";

const backendDirectory = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const topologyFile = path.join(backendDirectory, "topo.py");
const outputLimit = 8000;

interface RuntimeState {
  phase: string;
  child: ChildProcessByStdio<null, Readable, Readable> | null;
  stdout: string;
  stderr: string;
  exitCode: number | null;
  signal: NodeJS.Signals | null;
  stopTimer: NodeJS.Timeout | null;
  message: string;
  ownerId: string | null;
  projectId: string | null;
}

const runtime: RuntimeState = {
  phase: "stopped",
  child: null,
  stdout: "",
  stderr: "",
  exitCode: null,
  signal: null,
  stopTimer: null,
  message: "",
  ownerId: null,
  projectId: null,
};

function appendOutput(current: string, chunk: Buffer): string {
  return (current + chunk.toString()).slice(-outputLimit);
}

function authenticateSudo(): Promise<void> {
  return new Promise((resolve, reject) => {
    const auth = spawn("sudo", ["-v"], { stdio: "inherit" });
    const timeout = setTimeout(() => {
      auth.kill("SIGTERM");
      reject(new HttpError("A autenticação sudo expirou. Tente iniciar novamente.", 403));
    }, 120000);

    auth.once("error", (error) => {
      clearTimeout(timeout);
      reject(new HttpError(`Não foi possível executar sudo: ${error.message}`, 500));
    });
    auth.once("close", (code) => {
      clearTimeout(timeout);
      if (code === 0) resolve();
      else reject(new HttpError("Autenticação sudo cancelada ou não autorizada.", 403));
    });
  });
}

function startProcess(): void {
  runtime.stdout = "";
  runtime.stderr = "";
  runtime.exitCode = null;
  runtime.signal = null;
  runtime.message = "";

  const child = spawn("sudo", ["-n", "python3", topologyFile], {
    cwd: backendDirectory,
    env: { ...process.env, PYTHONUNBUFFERED: "1" },
    stdio: ["ignore", "pipe", "pipe"],
  });
  runtime.child = child;
  child.stdout.on("data", (chunk: Buffer) => { runtime.stdout = appendOutput(runtime.stdout, chunk); });
  child.stderr.on("data", (chunk: Buffer) => { runtime.stderr = appendOutput(runtime.stderr, chunk); });
  child.once("spawn", () => {
    if (runtime.phase === "starting") runtime.phase = "running";
  });
  child.once("error", (error) => {
    runtime.phase = "error";
    runtime.stderr = appendOutput(runtime.stderr, Buffer.from(`${error.message}\n`));
    runtime.child = null;
  });
  child.once("close", (code, signal) => {
    clearTimeout(runtime.stopTimer ?? undefined);
    runtime.stopTimer = null;
    runtime.exitCode = code;
    runtime.signal = signal;
    runtime.phase = code === 0 || signal === "SIGINT" || signal === "SIGTERM" ? "stopped" : "error";
    if (signal === "SIGKILL") {
      runtime.message = "O processo foi encerrado à força; verifique os recursos Mininet antes de iniciar outra topologia.";
    } else if (runtime.phase === "error") {
      runtime.message = "O processo Mininet terminou com erro.";
    }
    runtime.child = null;
  });
}

export async function startTopology(topology: Topology, userId: string, projectId: string) {
  if (runtime.child || ["starting", "running", "stopping"].includes(runtime.phase)) {
    throw new HttpError("Já existe uma topologia em execução ou iniciando.", 409);
  }

  const script = generateManagedPython(topology);
  runtime.phase = "starting";
  runtime.ownerId = userId;
  runtime.projectId = projectId;
  try {
    await authenticateSudo();
    await writeFile(topologyFile, script, { encoding: "utf8", mode: 0o644 });
    startProcess();
    return getRuntimeStatus(userId);
  } catch (error) {
    runtime.phase = "stopped";
    runtime.ownerId = null;
    runtime.projectId = null;
    throw error;
  }
}

export async function stopTopology(userId: string, projectId: string) {
  if (runtime.ownerId !== userId || runtime.projectId !== projectId) {
    throw new HttpError("Você não pode interromper esta topologia.", 403);
  }
  if (!runtime.child) return getRuntimeStatus(userId);

  runtime.phase = "stopping";
  runtime.child.kill("SIGTERM");
  clearTimeout(runtime.stopTimer ?? undefined);
  runtime.stopTimer = setTimeout(() => {
    if (runtime.child) {
      runtime.phase = "cleanup-needed";
      runtime.message = "Mininet ainda está finalizando a topologia. Aguarde antes de tentar novamente.";
    }
  }, 10000);
  runtime.stopTimer.unref();
  return getRuntimeStatus(userId);
}

export function isProjectActive(projectId: string): boolean {
  return runtime.projectId === projectId && ["starting", "running", "stopping", "cleanup-needed"].includes(runtime.phase);
}

export function getRuntimeStatus(userId: string) {
  if (runtime.ownerId !== userId) {
    if (runtime.child) return { status: "busy", message: "Outra sessão está usando o runtime Mininet." };
    return { status: "stopped", output: "", message: "", exitCode: null, signal: null, projectId: null };
  }
  return {
    status: runtime.phase,
    output: `${runtime.stdout}${runtime.stderr}`.slice(-outputLimit),
    message: runtime.message,
    exitCode: runtime.exitCode,
    signal: runtime.signal,
    projectId: runtime.ownerId === userId ? runtime.projectId : null,
  };
}

export function stopRuntimeOnShutdown(): void {
  if (runtime.child) {
    runtime.phase = "stopping";
    runtime.child.kill("SIGTERM");
  }
}