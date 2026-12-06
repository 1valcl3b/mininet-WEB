import type { Topology } from "@/schemas/topology.schema.ts";

/** Projeto com a topologia já decodificada (no banco ela fica como texto JSON). */
export interface Project {
  id: string;
  name: string;
  description: string;
  topology: Topology;
  createdAt: Date;
  updatedAt: Date;
  userId: string;
}

export interface ProjectInput {
  name?: string;
  description?: string;
  topology?: Topology;
}

/** Uma versão salva da topologia (tabela ConfigurationHistory). */
export interface ProjectRevision {
  id: string;
  version: number;
  snapshot: Topology;
  createdAt: Date;
  projectId: string;
  userId: string;
}
