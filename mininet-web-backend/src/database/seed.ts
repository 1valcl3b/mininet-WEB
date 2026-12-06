import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import prisma from "@/database/database.ts";
import { topologySchema } from "@/schemas/topology.schema.ts";
import { hashPassword } from "@/utils/password.ts";

interface Seed {
  users: { username: string; password: string }[];
  projects: { name: string; description: string; owner: string; topology: unknown }[];
}

async function seed() {
  const file = resolve("prisma", "seeders.json");

  const { users, projects } = JSON.parse(readFileSync(file, "utf-8")) as Seed;

  // O upsert pelo campo único torna o seed repetível.
  for (const { username, password } of users) {
    await prisma.user.upsert({
      where: { username },
      update: {},
      // A senha do seed também entra como hash: não há atalho para o banco.
      create: { username, passwordHash: await hashPassword(password) },
    });
  }

  for (const project of projects) {
    const owner = await prisma.user.findUniqueOrThrow({ where: { username: project.owner } });

    // A topologia do seed passa pelo mesmo schema da API: um seed inválido falha aqui, e não no editor.
    const topology = JSON.stringify(topologySchema.parse(project.topology));

    const exists = await prisma.project.findUnique({
      where: { userId_name: { userId: owner.id, name: project.name } },
    });

    if (exists) {
      continue;
    }

    // Como na API: o projeto nasce com a revisão 1 do histórico.
    await prisma.project.create({
      data: {
        name: project.name,
        description: project.description,
        topology,
        userId: owner.id,
        revisions: { create: { version: 1, snapshot: topology, userId: owner.id } },
      },
    });
  }

  console.log("Database seeded");
}

seed()
  .then(() => prisma.$disconnect())
  .catch(async (error) => {
    console.error(error);
    await prisma.$disconnect();
    process.exit(1);
  });
