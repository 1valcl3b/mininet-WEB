/**
 * Apoio para os testes de API.
 *
 * Quase todo teste precisa de um usuário autenticado antes de chegar ao que quer verificar.
 * As funções daqui fazem isso pela porta da frente, pelas próprias rotas da API
 * (`POST /users` e `POST /signin`), e não escrevendo direto no banco.
 *
 * Este arquivo não termina em `.test.ts`: o test runner não o executa como suíte.
 */
import { randomUUID } from "node:crypto";
import { after } from "node:test";

import request from "supertest";

import prisma from "@/database/database.ts";
import app from "@/index.ts";

// Cada arquivo de teste roda num processo: sem desconectar, o Prisma segura o processo aberto.
after(async () => {
  await prisma.$disconnect();
});

/** Senha única da suíte: longa o bastante para passar no schema. */
export const PASSWORD = "senha-de-teste-123";

/**
 * O banco é um só para a suíte inteira: um nome fixo faria o segundo teste a usá-lo
 * falhar com 409 sem nada de errado com a rota.
 */
export function unique(prefix: string): string {
  return `${prefix}-${randomUUID().slice(0, 8)}`;
}

export interface TestUser {
  id: string;
  username: string;
  token: string;
  /** Pronto para `.set(user.headers)` no supertest. */
  headers: Record<string, string>;
}

/** Cadastra um usuário e já faz login, devolvendo o token pronto para uso. */
export async function createUser(prefix = "user"): Promise<TestUser> {
  const username = unique(prefix);

  const created = await request(app)
    .post("/api/users")
    .set("Content-Type", "application/json")
    .send({ username, password: PASSWORD });

  if (created.status !== 201) {
    throw new Error(`Falha ao criar usuário de teste: ${created.status} ${JSON.stringify(created.body)}`);
  }

  const session = await request(app)
    .post("/api/signin")
    .set("Content-Type", "application/json")
    .send({ username, password: PASSWORD });

  if (session.status !== 200) {
    throw new Error(`Falha no login de teste: ${session.status} ${JSON.stringify(session.body)}`);
  }

  const token = session.body.token as string;

  return { id: created.body.user.id as string, username, token, headers: { Authorization: `Bearer ${token}` } };
}

/** Topologia mínima válida: um host ligado a um switch. */
export const sampleTopology = {
  version: 1,
  nodes: [
    { id: "host-1", type: "host", x: 80, y: 120 },
    { id: "switch-1", type: "switch", x: 260, y: 120 },
  ],
  links: [{ source: "host-1", target: "switch-1" }],
};

/** Cria um projeto do usuário informado e devolve o projeto da resposta. */
export async function createProject(
  user: TestUser,
  payload: Partial<{ name: string; description: string; topology: unknown }> = {},
) {
  const response = await request(app)
    .post("/api/projects")
    .set(user.headers)
    .set("Content-Type", "application/json")
    .send({ name: unique("Projeto"), topology: sampleTopology, ...payload });

  if (response.status !== 201) {
    throw new Error(`Falha ao criar projeto de teste: ${response.status} ${JSON.stringify(response.body)}`);
  }

  return response.body.project as { id: string; name: string; topology: unknown };
}

/** Um UUID válido que não corresponde a nenhum registro: o caso de 404. */
export function missingId(): string {
  return randomUUID();
}

export { app, request };
