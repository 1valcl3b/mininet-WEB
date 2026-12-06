import prisma from "@/database/database.ts";
import type { User, UserInput } from "@/types/User.d.ts";

/** Só estes campos saem do banco para a API: o hash da senha fica de fora. */
const publicFields = {
  id: true,
  username: true,
  createdAt: true,
} as const;

async function create(data: UserInput): Promise<User> {
  return prisma.user.create({ data, select: publicFields });
}

async function readById(id: string): Promise<User> {
  const user = await prisma.user.findUnique({ where: { id }, select: publicFields });

  if (!user) {
    throw new Error("User not found");
  }

  return user;
}

/** Usado só no login: é a única leitura que traz o hash da senha. */
async function readByUsername(username: string) {
  return prisma.user.findUnique({ where: { username } });
}

export default { create, readById, readByUsername };
