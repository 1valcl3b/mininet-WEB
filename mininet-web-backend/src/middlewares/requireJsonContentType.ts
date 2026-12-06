import type { NextFunction, Request, Response } from "express";

import HttpError from "@/errors/HttpError.ts";

/** Rotas com corpo só aceitam JSON: um formulário ou texto puro chegaria vazio ao schema. */
export const requireJsonContentType = (req: Request, _res: Response, next: NextFunction) => {
  if (!req.headers["content-type"]?.startsWith("application/json")) {
    throw new HttpError("Content-Type must be application/json", 415);
  }

  next();
};
