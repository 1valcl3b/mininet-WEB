import type { Request, Response } from "express";

import HttpError from "../errors/HttpError.js";
import { validatedBody } from "../middlewares/validate.js";
import User from "../models/User.js";
import { createUserSchema } from "../schemas/auth.schema.js";
import AuditLog from "../models/AuditLog.js";
import { hashPassword } from "../utils/password.js";
import { signJwt } from "../utils/jwt.js";

type CreateUser = ReturnType<typeof createUserSchema.parse>;

async function create(req: Request, res: Response) {
  const input = validatedBody<CreateUser>(req);
  if (await User.readByUsername(input.username)) throw new HttpError("Este nome de usuário já está cadastrado.", 409);
  const user = await User.create({
    username: input.username,
    passwordHash: await hashPassword(input.password),
  });
  await AuditLog.create(user.id, "user.created");
  res.status(201).json({ user, token: signJwt(user.id) });
}

async function me(req: Request, res: Response) {
  const user = await User.readById(req.userId!);
  if (!user) throw new HttpError("Usuário não encontrado.", 404);
  res.json({ user });
}

export default { create, me };