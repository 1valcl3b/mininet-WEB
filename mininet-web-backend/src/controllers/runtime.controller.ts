import type { Request, Response } from "express";

import HttpError from "@/errors/HttpError.ts";
import { validated } from "@/middlewares/validate.ts";
import AuditLog from "@/models/AuditLog.ts";
import Project from "@/models/Project.ts";
import { showProjectSchema } from "@/schemas/project.schema.ts";
import { createTerminalSchema } from "@/schemas/runtime.schema.ts";
import { pingAll } from "@/services/pingall.ts";
import { createTerminalTicket } from "@/services/terminalSessions.ts";
import { getRuntimeStatus, startTopology, stopTopology } from "@/services/topologyRuntime.ts";

async function readProject(req: Request) {
  const { params } = validated(req, showProjectSchema);

  return Project.readById(params.id, req.userId as string).catch(() => {
    throw new HttpError("Projeto não encontrado.", 404);
  });
}

async function status(req: Request, res: Response) {
  return res.json(getRuntimeStatus(req.userId as string));
}

/** Gera o topo.py do projeto salvo e pede ao agente root que o execute. */
async function start(req: Request, res: Response) {
  const project = await readProject(req);

  const result = await startTopology(project.topology, req.userId as string, project.id);

  await AuditLog.create(req.userId as string, "topology.started", {}, project.id);

  return res.status(202).json(result);
}

async function stop(req: Request, res: Response) {
  const project = await readProject(req);

  const result = await stopTopology(req.userId as string, project.id);

  await AuditLog.create(req.userId as string, "topology.stop_requested", {}, project.id);

  return res.status(202).json(result);
}

/** Ticket de uso único para abrir o WebSocket do terminal de um nó. */
async function createTerminal(req: Request, res: Response) {
  const { body } = validated(req, createTerminalSchema);

  return res.status(201).json(createTerminalTicket(req.userId as string, body.nodeId));
}

async function pingall(req: Request, res: Response) {
  return res.json(await pingAll(req.userId as string));
}

export default { status, start, stop, createTerminal, pingall };
