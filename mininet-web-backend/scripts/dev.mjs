#!/usr/bin/env node
/*
 * `npm run dev`: sobe o agente root e depois o backend, num comando só.
 *
 * 1. Inicia o agente com sudo ANTES do tsx watch, enquanto ninguém mais lê o teclado:
 *    a senha (se o sudo pedir) é digitada aqui sem disputa. O agente vai para segundo plano
 *    e o sudo termina, devolvendo o terminal intacto.
 * 2. Mostra o log do agente neste terminal, com o prefixo [agente].
 * 3. Roda o backend com tsx watch. Ao sair (Ctrl+C), o agente percebe que este processo
 *    terminou, derruba a rede em execução e encerra.
 */
import { spawn, spawnSync } from "node:child_process";
import { closeSync, openSync, readSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const backendDirectory = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const agentScript = path.join(backendDirectory, "scripts", "mininet_agent.py");
const tsx = path.join(backendDirectory, "node_modules", ".bin", "tsx");
const agentLog = path.join(path.dirname(process.env.MININET_WEB_AGENT_SOCKET ?? "/run/mininet-web/agent.sock"), "agent.log");

console.log("[mininet-web] iniciando o agente root (o sudo pode pedir sua senha)...");
const agent = spawnSync("sudo", ["python3", agentScript, "--daemon", "--owner-pid", String(process.pid)], {
  stdio: "inherit",
  cwd: backendDirectory,
});
if (agent.status !== 0) {
  console.error("[mininet-web] o agente root não subiu; o backend vai rodar, mas não conseguirá iniciar topologias.");
}

// Espelha o log do agente (arquivo do seu usuário, criado pelo agente).
let offset = 0;
const logTimer = setInterval(() => {
  let size;
  try {
    size = statSync(agentLog).size;
  } catch {
    return;
  }
  if (size < offset) offset = 0;
  if (size === offset) return;
  const buffer = Buffer.alloc(size - offset);
  const fd = openSync(agentLog, "r");
  try {
    readSync(fd, buffer, 0, buffer.length, offset);
  } finally {
    closeSync(fd);
  }
  offset = size;
  for (const line of buffer.toString().split("\n")) {
    if (line.trim()) console.log(`[agente] ${line}`);
  }
}, 400);

const backend = spawn(tsx, ["watch", "--env-file=.env", "src/index.ts"], {
  stdio: "inherit",
  cwd: backendDirectory,
});

// Ctrl+C chega a todo o grupo (inclusive ao tsx); aqui só esperamos o backend sair.
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) {
  process.on(signal, () => {
    if (signal !== "SIGINT") backend.kill(signal);
  });
}
backend.on("exit", (code, signal) => {
  clearInterval(logTimer);
  process.exit(code ?? (signal ? 1 : 0));
});
