import type { Request, Response } from "express";

import HttpError from "../errors/HttpError.js";
import { validatedBody } from "../middlewares/validate.js";
import AuditLog from "../models/AuditLog.js";
import Project, { decodeTopology } from "../models/Project.js";
import { createProjectSchema, updateProjectSchema } from "../schemas/project.schema.js";
import { topologySchema } from "../schemas/topology.schema.js";
import { isProjectActive } from "../services/topologyRuntime.js";

type CreateProject = ReturnType<typeof createProjectSchema.parse>;
type UpdateProject = ReturnType<typeof updateProjectSchema.parse>;

function serializeProject(project: Awaited<ReturnType<typeof Project.create>>) {
  return { ...project, topology: decodeTopology(project.topology) };
}

async function list(req: Request, res: Response) {
  const projects = await Project.listByUser(req.userId!);
  res.json({ projects: projects.map(serializeProject) });
}

async function create(req: Request, res: Response) {
  const input = validatedBody<CreateProject>(req);
  const topology = input.topology ?? topologySchema.parse({ version: 1, nodes: [], links: [] });
  const project = await Project.create(req.userId!, {
    name: input.name,
    description: input.description,
    topology,
  });
  await AuditLog.create(req.userId!, "project.created", { name: project.name }, project.id);
  res.status(201).json({ project: serializeProject(project) });
}

async function read(req: Request, res: Response) {
  const project = await Project.findOwned(String(req.params.id), req.userId!);
  if (!project) throw new HttpError("Projeto não encontrado.", 404);
  res.json({ project: serializeProject(project) });
}

async function update(req: Request, res: Response) {
  const input = validatedBody<UpdateProject>(req);
  const project = await Project.update(String(req.params.id), req.userId!, input);
  if (!project) throw new HttpError("Projeto não encontrado.", 404);
  await AuditLog.create(req.userId!, "project.updated", {
    fields: Object.keys(input),
  }, project.id);
  res.json({ project: serializeProject(project) });
}

async function remove(req: Request, res: Response) {
  const project = await Project.findOwned(String(req.params.id), req.userId!);
  if (!project) throw new HttpError("Projeto não encontrado.", 404);
  if (isProjectActive(project.id)) throw new HttpError("Pare a topologia antes de remover o projeto.", 409);
  await Project.delete(project.id, req.userId!);
  await AuditLog.create(req.userId!, "project.deleted", { name: project.name });
  res.status(204).end();
}

async function history(req: Request, res: Response) {
  const project = await Project.findOwned(String(req.params.id), req.userId!);
  if (!project) throw new HttpError("Projeto não encontrado.", 404);
  const revisions = await Project.history(project.id);
  res.json({ revisions: revisions.map((revision) => ({
    ...revision,
    snapshot: decodeTopology(revision.snapshot),
  })) });
}

export default { list, create, read, update, remove, history };