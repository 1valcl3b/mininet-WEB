import { z } from "zod";

/** Nome de usuário em minúsculas: "Ana" e "ana" são a mesma conta. */
export const username = z.string().trim().min(3, "O usuário deve ter no mínimo 3 caracteres").max(32)
  .regex(/^[A-Za-z0-9._-]+$/, "Use apenas letras, números, ponto, hífen e sublinhado")
  .transform((value) => value.toLowerCase());

/**
 * `strictObject` recusa chaves que o schema não declara: um cadastro com
 * `"id": "..."` vira 400, em vez de ser ignorado em silêncio.
 * O limite de 72 caracteres é o do bcrypt.
 */
const createBody = z.strictObject({
  username,
  password: z.string().min(8, "A senha deve ter no mínimo 8 caracteres").max(72),
});

export const createUserSchema = z.object({ body: createBody });

export type CreateUserBody = z.infer<typeof createBody>;
