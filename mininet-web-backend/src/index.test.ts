import assert from "node:assert/strict";
import { after, beforeEach, describe, it } from "node:test";

import prisma from "./database/database.js";
import { http, register, sampleTopology, withToken } from "./test/support.js";

beforeEach(async () => {
  await prisma.auditLog.deleteMany();
  await prisma.configurationHistory.deleteMany();
  await prisma.project.deleteMany();
  await prisma.user.deleteMany();
});

after(async () => {
  await prisma.$disconnect();
});

describe("API e autenticação", () => {
  it("expõe componentes e documentação sem autenticação", async () => {
    const components = await http.get("/api/components");
    const docs = await http.get("/api/docs.json");

    assert.equal(components.status, 200);
    assert.deepEqual(components.body.map((component: { type: string }) => component.type), [
      "host", "switch", "controller", "router", "nat",
    ]);
    assert.equal(docs.body.openapi, "3.0.3");
  });

  it("exige token nas rotas privadas e rejeita token inválido", async () => {
    assert.equal((await http.get("/api/projects")).status, 401);
    assert.equal((await http.get("/api/projects").set("Authorization", "Bearer bad.token" )).status, 401);
  });

  it("registra usuário com senha protegida e permite login", async () => {
    const result = await register("Ana_01");
    assert.equal(result.response.status, 201);
    assert.equal(result.user.username, "ana_01");
    assert.equal("email" in result.user, false);
    assert.equal("name" in result.user, false);
    assert.equal("passwordHash" in result.user, false);

    const login = await http.post("/api/signin").send({
      username: "ANA_01",
      password: "topology-secret-123",
    });
    assert.equal(login.status, 200);
    assert.equal(login.body.user.id, result.user.id);
    assert.equal((await http.get("/api/users/me").set(withToken(login.body.token))).body.user.username, "ana_01");
    assert.equal((await http.post("/api/signin").send({
      username: "ana_01",
      password: "wrong-password",
    })).status, 401);
  });

  it("valida campos e rejeita cadastro duplicado", async () => {
    const invalid = await http.post("/api/users").send({ username: "x", password: "1" });
    assert.equal(invalid.status, 400);
    assert.ok(Array.isArray(invalid.body.issues));

    await register("ana_duplicada");
    assert.equal((await http.post("/api/users").send({
      username: "ANA_DUPLICADA",
      password: "topology-secret-123",
    })).status, 409);
  });

  it("calcula o plano de endereçamento e o topo.py sem autenticação", async () => {
    const response = await http.post("/api/topology/plan").send({
      version: 1,
      nodes: [
        { id: "host-1", type: "host", x: 0, y: 0 },
        { id: "router-1", type: "router", x: 0, y: 0 },
        { id: "host-2", type: "host", x: 0, y: 0 },
      ],
      links: [{ source: "host-1", target: "router-1" }, { source: "router-1", target: "host-2" }],
    });
    assert.equal(response.status, 200);
    assert.deepEqual(response.body.plan.networks.map((n: { subnet: string }) => n.subnet), ["10.0.1.0/24", "10.0.2.0/24"]);
    assert.match(response.body.python, /class LinuxRouter\(Node\)/);
    assert.equal((await http.post("/api/topology/plan").send({ version: 1, nodes: [], links: [] })).status, 400);
  });

  it("bloqueia origens que não foram configuradas", async () => {
    const response = await http.get("/api/health").set("Origin", "https://example.test");
    assert.equal(response.status, 403);
  });
});

describe("projetos, revisões e auditoria", () => {
  it("persiste topologia, cria revisões e mantém projetos isolados por usuário", async () => {
    const owner = await register("Owner");
    const other = await register("Other");
    const created = await http.post("/api/projects")
      .set(withToken(owner.token))
      .send({ name: "Campus", description: "Lab principal", topology: sampleTopology });

    assert.equal(created.status, 201);
    const projectId = created.body.project.id as string;
    assert.deepEqual(created.body.project.topology, sampleTopology);
    assert.equal((await http.get("/api/projects").set(withToken(owner.token))).body.projects.length, 1);
    assert.equal((await http.get(`/api/projects/${projectId}`).set(withToken(other.token))).status, 404);

    const changedTopology = {
      ...sampleTopology,
      nodes: [...sampleTopology.nodes, { id: "host-2", type: "host", x: 430, y: 120 }],
      links: [...sampleTopology.links, { source: "host-2", target: "switch-1" }],
    };
    const updated = await http.put(`/api/projects/${projectId}`)
      .set(withToken(owner.token))
      .send({ topology: changedTopology });
    assert.equal(updated.status, 200);

    const history = await http.get(`/api/projects/${projectId}/history`).set(withToken(owner.token));
    assert.deepEqual(history.body.revisions.map((revision: { version: number }) => revision.version), [2, 1]);
    assert.deepEqual(history.body.revisions[0].snapshot, changedTopology);

    const logs = await http.get("/api/logs?limit=20").set(withToken(owner.token));
    assert.ok(logs.body.logs.some((log: { action: string }) => log.action === "project.created"));
    assert.ok(logs.body.logs.some((log: { action: string }) => log.action === "project.updated"));
    assert.equal((await http.delete(`/api/projects/${projectId}`).set(withToken(other.token))).status, 404);
    assert.equal((await http.delete(`/api/projects/${projectId}`).set(withToken(owner.token))).status, 204);
  });

  it("rejeita topologia com enlace para nó inexistente", async () => {
    const user = await register();
    const response = await http.post("/api/projects")
      .set(withToken(user.token))
      .send({
        name: "Invalid",
        topology: {
          version: 1,
          nodes: [{ id: "host-1", type: "host" }],
          links: [{ source: "host-1", target: "missing" }],
        },
      });
    assert.equal(response.status, 400);
  });
});
describe("terminais da rede em execução", () => {
  it("explica como iniciar o agente root quando ele não está rodando", async () => {
    const user = await register();
    const created = await http.post("/api/projects")
      .set(withToken(user.token))
      .send({ name: "Sem agente", topology: sampleTopology });
    const response = await http.post(`/api/projects/${created.body.project.id}/start`)
      .set(withToken(user.token))
      .send({});
    assert.equal(response.status, 503);
    assert.match(response.body.error, /npm run agent/);

    const status = await http.get("/api/runtime/status").set(withToken(user.token));
    assert.equal(status.body.status, "stopped");
  });

  it("exige autenticação e corpo válido para pedir um terminal", async () => {
    assert.equal((await http.post("/api/runtime/terminals").send({ nodeId: "host-1" })).status, 401);
    const user = await register();
    const invalid = await http.post("/api/runtime/terminals").set(withToken(user.token)).send({});
    assert.equal(invalid.status, 400);
  });

  it("recusa terminal quando não há topologia do usuário em execução", async () => {
    const user = await register();
    const status = await http.get("/api/runtime/status").set(withToken(user.token));
    assert.equal(status.body.status, "stopped");
    assert.deepEqual(status.body.nodes, []);

    const response = await http.post("/api/runtime/terminals")
      .set(withToken(user.token))
      .send({ nodeId: "host-1" });
    assert.equal(response.status, 409);
  });
});
