import type { Request, Response } from "express";

import HttpError from "@/errors/HttpError.ts";
import { validated } from "@/middlewares/validate.ts";
import AuditLog from "@/models/AuditLog.ts";
import Project from "@/models/Project.ts";
import {
  createProjectSchema,
  removeProjectSchema,
  showProjectSchema,
  updateProjectSchema,
} from "@/schemas/project.schema.ts";
import { isProjectActive } from "@/services/topologyRuntime.ts";

function isUniqueViolation(error: unknown): boolean {
  return error instanceof Error && error.message.includes("Unique constraint");
}

async function create(req: Request, res: Response) {
  const { body } = validated(req, createProjectSchema);

  try {
    // `req.userId` é o dono: o cliente não escolhe de quem é o projeto.
    const project = await Project.create({ ...body, userId: req.userId as string });

    await AuditLog.create(req.userId as string, "project.created", { name: project.name }, project.id);

    return res.status(201).json({ project });
  } catch (error) {
    if (isUniqueViolation(error)) {
      throw new HttpError("Já existe um projeto com esse nome.", 409);
    }

    throw error;
  }
}

async function read(req: Request, res: Response) {
  return res.json({ projects: await Project.read({ userId: req.userId as string }) });
}

async function readById(req: Request, res: Response) {
  const { params } = validated(req, showProjectSchema);

  try {
    return res.json({ project: await Project.readById(params.id, req.userId as string) });
  } catch {
    throw new HttpError("Projeto não encontrado.", 404);
  }
}

async function update(req: Request, res: Response) {
  const { params, body } = validated(req, updateProjectSchema);

  try {
    const project = await Project.update({ ...body, id: params.id, userId: req.userId as string });

    await AuditLog.create(req.userId as string, "project.updated", { fields: Object.keys(body) }, project.id);

    return res.json({ project });
  } catch (error) {
    if (error instanceof Error && error.message === "Project not found") {
      throw new HttpError("Projeto não encontrado.", 404);
    }

    if (isUniqueViolation(error)) {
      throw new HttpError("Já existe um projeto com esse nome.", 409);
    }

    throw error;
  }
}

async function remove(req: Request, res: Response) {
  const { params } = validated(req, removeProjectSchema);

  const project = await Project.readById(params.id, req.userId as string).catch(() => {
    throw new HttpError("Projeto não encontrado.", 404);
  });

  // Apagar o projeto com a rede no ar deixaria o Mininet rodando sem dono.
  if (isProjectActive(project.id)) {
    throw new HttpError("Pare a topologia antes de remover o projeto.", 409);
  }

  await Project.remove(project.id, req.userId as string);

  await AuditLog.create(req.userId as string, "project.deleted", { name: project.name });

  return res.sendStatus(204);
}

async function readHistory(req: Request, res: Response) {
  const { params } = validated(req, showProjectSchema);

  try {
    return res.json({ revisions: await Project.readHistory(params.id, req.userId as string) });
  } catch {
    throw new HttpError("Projeto não encontrado.", 404);
  }
}

export default { create, read, readById, update, remove, readHistory };
