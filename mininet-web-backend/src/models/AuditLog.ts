import prisma from "../database/database.js";

export default {
  create(userId: string, action: string, details: object = {}, projectId?: string) {
    return prisma.auditLog.create({
      data: {
        userId,
        action,
        details: JSON.stringify(details),
        ...(projectId ? { projectId } : {}),
      },
    });
  },

  listByUser(userId: string, limit: number) {
    return prisma.auditLog.findMany({
      where: { userId },
      include: { project: { select: { id: true, name: true } } },
      orderBy: { createdAt: "desc" },
      take: limit,
    });
  },
};