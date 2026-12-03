import type { Request, Response } from "express";

import HttpError from "../errors/HttpError.js";
import AuditLog from "../models/AuditLog.js";
import Project from "../models/Project.js";
import { decodeTopology } from "../models/Project.js";
import { getRuntimeStatus, startTopology, stopTopology } from "../services/topologyRuntime.js";

async function status(req: Request, res: Response) {
  res.json(getRuntimeStatus(req.userId!));
}

async function start(req: Request, res: Response) {
  const project = await Project.findOwned(String(req.params.id), req.userId!);
  if (!project) throw new HttpError("Projeto não encontrado.", 404);
  const result = await startTopology(decodeTopology(project.topology), req.userId!, project.id);
  await AuditLog.create(req.userId!, "topology.started", {}, project.id);
  res.status(202).json(result);
}

async function stop(req: Request, res: Response) {
  const project = await Project.findOwned(String(req.params.id), req.userId!);
  if (!project) throw new HttpError("Projeto não encontrado.", 404);
  const result = await stopTopology(req.userId!, project.id);
  await AuditLog.create(req.userId!, "topology.stop_requested", {}, project.id);
  res.status(202).json(result);
}

export default { status, start, stop };