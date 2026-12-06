import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { app, createProject, createUser, missingId, request } from "@/test/support.ts";

// Nos testes o agente root não roda: `.env.test` aponta o socket para um caminho que não existe.

describe("POST /api/projects/:id/start", () => {
  it("explica como iniciar o agente root quando ele não está rodando (503)", async () => {
    const user = await createUser("sem-agente");
    const project = await createProject(user);

    const response = await request(app).post(`/api/projects/${project.id}/start`).set(user.headers);
    const status = await request(app).get("/api/runtime/status").set(user.headers);

    assert.equal(response.status, 503);
    assert.match(response.body.error, /npm run agent/);
    assert.equal(status.body.status, "stopped");
  });

  it("responde 404 para projeto inexistente", async () => {
    const user = await createUser("start-404");

    const response = await request(app).post(`/api/projects/${missingId()}/start`).set(user.headers);

    assert.equal(response.status, 404);
  });
});

describe("GET /api/runtime/status", () => {
  it("sem rede no ar, o status é stopped e sem nós", async () => {
    const user = await createUser("status");

    const response = await request(app).get("/api/runtime/status").set(user.headers);

    assert.equal(response.status, 200);
    assert.equal(response.body.status, "stopped");
    assert.deepEqual(response.body.nodes, []);
  });
});

describe("POST /api/runtime/pingall", () => {
  it("exige token (401) e uma rede em execução (409)", async () => {
    const user = await createUser("pingall");

    const anonymous = await request(app).post("/api/runtime/pingall");
    const response = await request(app).post("/api/runtime/pingall").set(user.headers);

    assert.equal(anonymous.status, 401);
    assert.equal(response.status, 409);
    assert.match(response.body.error, /Start Topology/);
  });
});

describe("POST /api/runtime/terminals", () => {
  it("exige token (401) e corpo válido (400)", async () => {
    const user = await createUser("terminal");

    const anonymous = await request(app)
      .post("/api/runtime/terminals")
      .set("Content-Type", "application/json")
      .send({ nodeId: "host-1" });

    const invalid = await request(app)
      .post("/api/runtime/terminals")
      .set(user.headers)
      .set("Content-Type", "application/json")
      .send({});

    assert.equal(anonymous.status, 401);
    assert.equal(invalid.status, 400);
  });

  it("recusa terminal quando não há topologia do usuário em execução (409)", async () => {
    const user = await createUser("terminal-parado");

    const response = await request(app)
      .post("/api/runtime/terminals")
      .set(user.headers)
      .set("Content-Type", "application/json")
      .send({ nodeId: "host-1" });

    assert.equal(response.status, 409);
  });
});
