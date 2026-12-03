import { z } from "zod";

export const createUserSchema = z.object({
  username: z.string().trim().min(3).max(32)
    .regex(/^[A-Za-z0-9._-]+$/)
    .transform((value) => value.toLowerCase()),
  password: z.string().min(8).max(72),
}).strict();

export const signinSchema = z.object({
  username: z.string().trim().min(3).max(32)
    .regex(/^[A-Za-z0-9._-]+$/)
    .transform((value) => value.toLowerCase()),
  password: z.string().min(1).max(72),
}).strict();