import type { NextFunction, Request, Response } from "express";

import HttpError from "@/errors/HttpError.ts";
import { bearerSchema } from "@/schemas/auth.schema.ts";
import { verifyJwt } from "@/utils/jwt.ts";

/**
 * Autenticação: descobre *quem* está chamando.
 *
 * O schema confere a forma do cabeçalho `Authorization: Bearer <token>`; `verifyJwt` confere
 * assinatura e expiração. Os dois falham com 401: cabeçalho errado é "identifique-se".
 */
export const isAuthenticated = (req: Request, _res: Response, next: NextFunction) => {
  const parsed = bearerSchema.safeParse({ headers: req.headers });

  if (!parsed.success) {
    throw new HttpError("Token not provided", 401);
  }

  try {
    req.userId = verifyJwt(parsed.data.headers.authorization.slice("Bearer ".length)).sub;
  } catch {
    throw new HttpError("Token invalid or expired", 401);
  }

  next();
};
