import { z } from "zod";

import { username } from "@/schemas/user.schema.ts";

/**
 * No login a senha não tem mínimo: uma senha curta deve receber 401
 * ("credenciais inválidas"), e não 400 ("dado inválido").
 */
const signinBody = z.strictObject({
  username,
  password: z.string().min(1, "A senha é obrigatória").max(72),
});

export const bearerSchema = z.object({
  headers: z.object({
    authorization: z
      .string({ error: "Token not provided" })
      .regex(/^Bearer [\w-]+\.[\w-]+\.[\w-]+$/, "O cabeçalho deve ter o formato `Authorization: Bearer <token>`"),
  }),
});

export const signinSchema = z.object({ body: signinBody });

export type SigninBody = z.infer<typeof signinBody>;
