import prisma from "../database/database.js";

const publicFields = {
  id: true,
  username: true,
  createdAt: true,
} as const;

export default {
  create(data: { username: string; passwordHash: string }) {
    return prisma.user.create({ data, select: publicFields });
  },

  readByUsername(username: string) {
    return prisma.user.findUnique({ where: { username } });
  },

  readById(id: string) {
    return prisma.user.findUnique({ where: { id }, select: publicFields });
  },
};