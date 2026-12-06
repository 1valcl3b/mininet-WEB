import prisma from "@/database/database.ts";
import type { AuditLog } from "@/types/AuditLog.d.ts";

/** Registra uma ação do usuário. `details` é gravado como texto JSON. */
async function create(userId: string, action: string, details: object = {}, projectId?: string): Promise<void> {
  await prisma.auditLog.create({
    data: {
      userId,
      action,
      details: JSON.stringify(details),
      ...(projectId ? { projectId } : {}),
    },
  });
}

/** Últimas ações do usuário, da mais recente para a mais antiga. */
async function read({ userId, limit }: { userId: string; limit: number }): Promise<AuditLog[]> {
  const logs = await prisma.auditLog.findMany({
    where: { userId },
    include: { project: { select: { id: true, name: true } } },
    orderBy: { createdAt: "desc" },
    take: limit,
  });

  return logs.map((log) => ({ ...log, details: JSON.parse(log.details) as Record<string, unknown> }));
}

export default { create, read };
