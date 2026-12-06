import prisma from "@/database/database.ts";
import type { Topology } from "@/schemas/topology.schema.ts";
import type { Project, ProjectInput, ProjectRevision } from "@/types/Project.d.ts";

const EMPTY_TOPOLOGY: Topology = { version: 1, nodes: [], links: [] };

/** No banco a topologia é texto JSON; para fora do model ela sai sempre como objeto. */
function decode<T extends { topology: string }>(project: T): Omit<T, "topology"> & { topology: Topology } {
  return { ...project, topology: JSON.parse(project.topology) as Topology };
}

/**
 * Cria o projeto e a revisão 1 na mesma transação: não existe projeto sem histórico.
 */
async function create({
  userId,
  name,
  description = "",
  topology = EMPTY_TOPOLOGY,
}: ProjectInput & { userId: string; name: string }): Promise<Project> {
  const snapshot = JSON.stringify(topology);

  const project = await prisma.$transaction(async (transaction) => {
    const created = await transaction.project.create({
      data: { userId, name, description, topology: snapshot },
    });

    await transaction.configurationHistory.create({
      data: { projectId: created.id, userId, version: 1, snapshot },
    });

    return created;
  });

  return decode(project);
}

/** Toda consulta é escopada pelo dono: ninguém vê o projeto de outro usuário. */
async function read({ userId }: { userId: string }): Promise<Project[]> {
  const projects = await prisma.project.findMany({
    where: { userId },
    orderBy: { updatedAt: "desc" },
  });

  return projects.map(decode);
}

/** O `userId` entra no `where`: o projeto de outro usuário responde 404, como se não existisse. */
async function readById(id: string, userId: string): Promise<Project> {
  const project = await prisma.project.findFirst({ where: { id, userId } });

  if (!project) {
    throw new Error("Project not found");
  }

  return decode(project);
}

/**
 * Atualiza os campos enviados. Se a topologia mudou, grava uma nova revisão
 * (versão seguinte) na mesma transação.
 */
async function update({
  id,
  userId,
  name,
  description,
  topology,
}: ProjectInput & { id: string; userId: string }): Promise<Project> {
  const project = await prisma.$transaction(async (transaction) => {
    const current = await transaction.project.findFirst({ where: { id, userId } });

    if (!current) {
      throw new Error("Project not found");
    }

    const snapshot = topology ? JSON.stringify(topology) : undefined;
    const updated = await transaction.project.update({
      where: { id },
      data: {
        ...(name !== undefined ? { name } : {}),
        ...(description !== undefined ? { description } : {}),
        ...(snapshot !== undefined ? { topology: snapshot } : {}),
      },
    });

    if (snapshot !== undefined && snapshot !== current.topology) {
      const latest = await transaction.configurationHistory.aggregate({
        where: { projectId: id },
        _max: { version: true },
      });

      await transaction.configurationHistory.create({
        data: { projectId: id, userId, version: (latest._max.version ?? 0) + 1, snapshot },
      });
    }

    return updated;
  });

  return decode(project);
}

/** `onDelete: Cascade` no schema apaga o histórico junto. */
async function remove(id: string, userId: string): Promise<boolean> {
  await readById(id, userId);

  await prisma.project.delete({ where: { id } });

  return true;
}

/** Revisões do projeto, da mais recente para a mais antiga. */
async function readHistory(id: string, userId: string): Promise<ProjectRevision[]> {
  await readById(id, userId);

  const revisions = await prisma.configurationHistory.findMany({
    where: { projectId: id },
    orderBy: { version: "desc" },
  });

  return revisions.map((revision) => ({ ...revision, snapshot: JSON.parse(revision.snapshot) as Topology }));
}

export default { create, read, readById, update, remove, readHistory };
