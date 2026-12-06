import { z } from "zod";

import { topologySchema } from "@/schemas/topology.schema.ts";

const name = z.string().trim().min(1, "O nome é obrigatório").max(80);
const description = z.string().trim().max(500);

const createBody = z.strictObject({
  name,
  description: description.optional().default(""),
  topology: topologySchema.optional(),
});

const updateBody = z.strictObject({
  name: name.optional(),
  description: description.optional(),
  topology: topologySchema.optional(),
}).refine((value) => Object.keys(value).length > 0, {
  message: "Informe ao menos um campo para atualizar.",
});

const params = z.object({
  id: z.string().uuid("O id deve ser um UUID"),
});

export const createProjectSchema = z.object({ body: createBody });
export const showProjectSchema = z.object({ params });
export const updateProjectSchema = z.object({ params, body: updateBody });
export const removeProjectSchema = z.object({ params });

export type CreateProjectBody = z.infer<typeof createBody>;
export type UpdateProjectBody = z.infer<typeof updateBody>;
