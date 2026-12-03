import prisma from "../database/database.js";
import type { Topology } from "../schemas/topology.schema.js";

function encodeTopology(topology: Topology): string {
  return JSON.stringify(topology);
}

export function decodeTopology(topology: string): Topology {
  return JSON.parse(topology) as Topology;
}

export default {
  listByUser(userId: string) {
    return prisma.project.findMany({
      where: { userId },
      orderBy: { updatedAt: "desc" },
    });
  },

  findOwned(id: string, userId: string) {
    return prisma.project.findFirst({ where: { id, userId } });
  },

  create(userId: string, data: { name: string; description: string; topology: Topology }) {
    const topology = encodeTopology(data.topology);
    return prisma.$transaction(async (transaction) => {
      const project = await transaction.project.create({
        data: { userId, name: data.name, description: data.description, topology },
      });
      await transaction.configurationHistory.create({
        data: { projectId: project.id, userId, version: 1, snapshot: topology },
      });
      return project;
    });
  },

  update(
    id: string,
    userId: string,
    data: { name?: string; description?: string; topology?: Topology },
  ) {
    return prisma.$transaction(async (transaction) => {
      const current = await transaction.project.findFirst({ where: { id, userId } });
      if (!current) return null;

      const topology = data.topology ? encodeTopology(data.topology) : undefined;
      const project = await transaction.project.update({
        where: { id },
        data: {
          ...(data.name !== undefined ? { name: data.name } : {}),
          ...(data.description !== undefined ? { description: data.description } : {}),
          ...(topology !== undefined ? { topology } : {}),
        },
      });

      if (topology !== undefined && topology !== current.topology) {
        const latest = await transaction.configurationHistory.aggregate({
          where: { projectId: id },
          _max: { version: true },
        });
        await transaction.configurationHistory.create({
          data: {
            projectId: id,
            userId,
            version: (latest._max.version ?? 0) + 1,
            snapshot: topology,
          },
        });
      }
      return project;
    });
  },

  delete(id: string, userId: string) {
    return prisma.project.deleteMany({ where: { id, userId } });
  },

  history(id: string) {
    return prisma.configurationHistory.findMany({
      where: { projectId: id },
      orderBy: { version: "desc" },
    });
  },
};