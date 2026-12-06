import type { Request, Response } from "express";

import { validated } from "@/middlewares/validate.ts";
import AuditLog from "@/models/AuditLog.ts";
import { readLogsSchema } from "@/schemas/log.schema.ts";

async function read(req: Request, res: Response) {
  const { query } = validated(req, readLogsSchema);

  return res.json({ logs: await AuditLog.read({ userId: req.userId as string, limit: query.limit }) });
}

export default { read };
