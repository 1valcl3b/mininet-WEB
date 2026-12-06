import { z } from "zod";

export const terminalRequestSchema = z.object({
  nodeId: z.string().min(1).max(64),
}).strict();
