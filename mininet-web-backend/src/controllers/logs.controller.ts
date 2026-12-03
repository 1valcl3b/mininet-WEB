import type { Request, Response } from "express";
import { z } from "zod";

import { validatedBody } from "../middlewares/validate.js";
import AuditLog from "../models/AuditLog.js";

export const logsQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(50),
}).strict();

type LogsQuery = ReturnType<typeof logsQuerySchema.parse>;

async function list(req: Request, res: Response) {
  const { limit } = validatedBody<LogsQuery>(req, "query");
  const logs = await AuditLog.listByUser(req.userId!, limit);
  res.json({ logs: logs.map((log) => ({ ...log, details: JSON.parse(log.details) })) });
}

export default { list };