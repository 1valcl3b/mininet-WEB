import type { ErrorRequestHandler, RequestHandler } from "express";
import { Prisma } from "@prisma/client";

import HttpError from "../errors/HttpError.js";

export const notFoundHandler: RequestHandler = (_req, res) => {
  res.status(404).json({ error: "Rota não encontrada." });
};

export const errorHandler: ErrorRequestHandler = (error, _req, res, _next) => {
  if (error instanceof SyntaxError && "body" in error) {
    res.status(400).json({ error: "JSON inválido." });
    return;
  }

  if (error instanceof HttpError) {
    res.status(error.code).json({
      error: error.message,
      ...(error.issues ? { issues: error.issues } : {}),
    });
    return;
  }

  if (error instanceof Error && error.message === "Origem não permitida.") {
    res.status(403).json({ error: error.message });
    return;
  }

  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    if (error.code === "P2002") {
      res.status(409).json({ error: "Já existe um registro com esses dados." });
      return;
    }
    if (error.code === "P2025") {
      res.status(404).json({ error: "Registro não encontrado." });
      return;
    }
  }

  console.error(error);
  res.status(500).json({ error: "Erro interno do servidor." });
};