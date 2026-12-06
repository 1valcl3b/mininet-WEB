import type { Request, Response } from "express";

import HttpError from "@/errors/HttpError.ts";
import { validated } from "@/middlewares/validate.ts";
import AuditLog from "@/models/AuditLog.ts";
import User from "@/models/User.ts";
import { signinSchema } from "@/schemas/auth.schema.ts";
import { signJwt } from "@/utils/jwt.ts";
import { verifyPassword } from "@/utils/password.ts";

async function signin(req: Request, res: Response) {
  const { body } = validated(req, signinSchema);

  const user = await User.readByUsername(body.username);

  /**
   * A mesma resposta para usuário inexistente e senha errada: distinguir os
   * dois casos entregaria a lista de usuários cadastrados.
   */
  if (!user || !(await verifyPassword(body.password, user.passwordHash))) {
    throw new HttpError("Usuário ou senha inválidos.", 401);
  }

  await AuditLog.create(user.id, "auth.signed_in");

  return res.json({
    user: { id: user.id, username: user.username, createdAt: user.createdAt },
    token: signJwt(user.id),
  });
}

export default { signin };
