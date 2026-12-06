import type { Request, Response } from "express";

import HttpError from "@/errors/HttpError.ts";
import { validated } from "@/middlewares/validate.ts";
import AuditLog from "@/models/AuditLog.ts";
import User from "@/models/User.ts";
import { createUserSchema } from "@/schemas/user.schema.ts";
import { signJwt } from "@/utils/jwt.ts";
import { hashPassword } from "@/utils/password.ts";

async function create(req: Request, res: Response) {
  const { body } = validated(req, createUserSchema);

  if (await User.readByUsername(body.username)) {
    throw new HttpError("Este nome de usuário já está cadastrado.", 409);
  }

  // A senha nunca chega ao banco em claro: só o hash do bcrypt.
  const user = await User.create({ username: body.username, passwordHash: await hashPassword(body.password) });

  await AuditLog.create(user.id, "user.created");

  return res.status(201).json({ user, token: signJwt(user.id) });
}

async function me(req: Request, res: Response) {
  try {
    return res.json({ user: await User.readById(req.userId as string) });
  } catch {
    throw new HttpError("Usuário não encontrado.", 404);
  }
}

export default { create, me };
