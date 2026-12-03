import type { Request, Response } from "express";

import HttpError from "../errors/HttpError.js";
import { validatedBody } from "../middlewares/validate.js";
import AuditLog from "../models/AuditLog.js";
import User from "../models/User.js";
import { signinSchema } from "../schemas/auth.schema.js";
import { signJwt } from "../utils/jwt.js";
import { verifyPassword } from "../utils/password.js";

type Signin = ReturnType<typeof signinSchema.parse>;

async function signin(req: Request, res: Response) {
  const input = validatedBody<Signin>(req);
  const user = await User.readByUsername(input.username);
  if (!user || !(await verifyPassword(input.password, user.passwordHash))) {
    throw new HttpError("Usuário ou senha inválidos.", 401);
  }
  await AuditLog.create(user.id, "auth.signed_in");
  res.json({
    user: { id: user.id, username: user.username, createdAt: user.createdAt },
    token: signJwt(user.id),
  });
}

export default { signin };