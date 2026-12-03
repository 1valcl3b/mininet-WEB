import { z } from "zod";

import { topologySchema } from "./topology.schema.js";

export const createProjectSchema = z.object({
  name: z.string().trim().min(1).max(80),
  description: z.string().trim().max(500).optional().default(""),
  topology: topologySchema.optional(),
}).strict();

export const updateProjectSchema = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  description: z.string().trim().max(500).optional(),
  topology: topologySchema.optional(),
}).strict().refine((value) => Object.keys(value).length > 0, {
  message: "Informe ao menos um campo para atualizar.",
});

export const projectIdSchema = z.object({
  id: z.string().uuid(),
}).strict();