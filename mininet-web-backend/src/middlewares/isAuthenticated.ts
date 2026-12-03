import type { NextFunction, Request, Response } from "express";

import HttpError from "../errors/HttpError.js";
import { verifyJwt } from "../utils/jwt.js";

export function isAuthenticated(req: Request, _res: Response, next: NextFunction) {
  const authorization = req.headers.authorization;
  if (!authorization?.startsWith("Bearer ")) {
    next(new HttpError("Token not provided", 401));
    return;
  }

  try {
    req.userId = verifyJwt(authorization.slice("Bearer ".length)).sub;
    next();
  } catch {
    next(new HttpError("Token invalid or expired", 401));
  }
}