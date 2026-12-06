import { z } from "zod";

const terminalBody = z.strictObject({
  nodeId: z.string().min(1).max(64),
});

export const createTerminalSchema = z.object({ body: terminalBody });
