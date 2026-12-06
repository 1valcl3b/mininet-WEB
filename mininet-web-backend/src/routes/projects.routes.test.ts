import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { app, createProject, createUser, missingId, request, sampleTopology } from "@/test/support.ts";

const changedTopology = {
  ...sampleTopology,
  nodes: [...sampleTopology.nodes, { id: "host-2", type: "host", x: 430, y: 120 }],
  links: [...sampleTopology.links, { source: "host-2", target: "switch-1" }],
};

describe("POST /api/projects", () => {
  it("cria o projeto com a topologia", async () => {
    const user = await createUser("criar");

    const response = await request(app)
      .post("/api/projects")
      .set(user.headers)
      .set("Content-Type", "application/json")
      .send({ name: "Campus", description: "Lab principal", topology: sampleTopology });

    assert.equal(response.status, 201);
    assert.equal(response.body.project.name, "Campus");
    assert.deepEqual(response.body.project.topology, sampleTopology);
  });

  it("recusa nome repetido do mesmo usuário (409)", async () => {
    const user = await createUser("nome-repetido");
    const project = await createProject(user);

    const response = await request(app)
      .post("/api/projects")
      .set(user.headers)
      .set("Content-Type", "application/json")
      .send({ name: project.name });

    assert.equal(response.status, 409);
  });

  it("recusa topologia com enlace para nó inexistente (400)", async () => {
    const user = await createUser("topologia-invalida");

    const response = await request(app)
      .post("/api/projects")
      .set(user.headers)
      .set("Content-Type", "application/json")
      .send({
        name: "Inválido",
        topology: { version: 1, nodes: [{ id: "host-1", type: "host", x: 0, y: 0 }], links: [{ source: "host-1", target: "missing" }] },
      });

    assert.equal(response.status, 400);
  });

  it("exige token (401)", async () => {
    const response = await request(app).post("/api/projects").set("Content-Type", "application/json").send({ name: "x" });

    assert.equal(response.status, 401);
  });
});

describe("GET /api/projects", () => {
  it("lista só os projetos do usuário", async () => {
    const owner = await createUser("dono");
    const other = await createUser("outro");
    await createProject(owner);

    const own = await request(app).get("/api/projects").set(owner.headers);
    const others = await request(app).get("/api/projects").set(other.headers);

    assert.equal(own.body.projects.length, 1);
    assert.equal(others.body.projects.length, 0);
  });
});

describe("GET /api/projects/:id", () => {
  it("o projeto de outro usuário responde 404, como se não existisse", async () => {
    const owner = await createUser("dono-leitura");
    const other = await createUser("intruso");
    const project = await createProject(owner);

    assert.equal((await request(app).get(`/api/projects/${project.id}`).set(owner.headers)).status, 200);
    assert.equal((await request(app).get(`/api/projects/${project.id}`).set(other.headers)).status, 404);
  });

  it("recusa id que não é UUID (400) e id inexistente (404)", async () => {
    const user = await createUser("ids");

    assert.equal((await request(app).get("/api/projects/123").set(user.headers)).status, 400);
    assert.equal((await request(app).get(`/api/projects/${missingId()}`).set(user.headers)).status, 404);
  });
});

describe("PUT /api/projects/:id e GET /api/projects/:id/history", () => {
  it("salvar uma topologia diferente cria uma nova revisão", async () => {
    const user = await createUser("revisoes");
    const project = await createProject(user);

    const updated = await request(app)
      .put(`/api/projects/${project.id}`)
      .set(user.headers)
      .set("Content-Type", "application/json")
      .send({ topology: changedTopology });

    const history = await request(app).get(`/api/projects/${project.id}/history`).set(user.headers);

    assert.equal(updated.status, 200);
    assert.deepEqual(history.body.revisions.map((revision: { version: number }) => revision.version), [2, 1]);
    assert.deepEqual(history.body.revisions[0].snapshot, changedTopology);
  });

  it("salvar a mesma topologia não cria revisão", async () => {
    const user = await createUser("sem-revisao");
    const project = await createProject(user);

    await request(app)
      .put(`/api/projects/${project.id}`)
      .set(user.headers)
      .set("Content-Type", "application/json")
      .send({ topology: sampleTopology });

    const history = await request(app).get(`/api/projects/${project.id}/history`).set(user.headers);

    assert.equal(history.body.revisions.length, 1);
  });

  it("recusa corpo vazio (400) e projeto de outro usuário (404)", async () => {
    const owner = await createUser("dono-update");
    const other = await createUser("intruso-update");
    const project = await createProject(owner);

    const empty = await request(app)
      .put(`/api/projects/${project.id}`)
      .set(owner.headers)
      .set("Content-Type", "application/json")
      .send({});

    const foreign = await request(app)
      .put(`/api/projects/${project.id}`)
      .set(other.headers)
      .set("Content-Type", "application/json")
      .send({ name: "Roubado" });

    assert.equal(empty.status, 400);
    assert.equal(foreign.status, 404);
  });
});

describe("DELETE /api/projects/:id", () => {
  it("remove o projeto do dono e recusa o de outro usuário", async () => {
    const owner = await createUser("dono-remocao");
    const other = await createUser("intruso-remocao");
    const project = await createProject(owner);

    assert.equal((await request(app).delete(`/api/projects/${project.id}`).set(other.headers)).status, 404);
    assert.equal((await request(app).delete(`/api/projects/${project.id}`).set(owner.headers)).status, 204);
    assert.equal((await request(app).get(`/api/projects/${project.id}`).set(owner.headers)).status, 404);
  });
});
