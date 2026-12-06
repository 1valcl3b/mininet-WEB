import { z } from "zod";

/** A query não é estrita: clientes e proxies acrescentam parâmetros próprios. */
const query = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

export const readLogsSchema = z.object({ query });
