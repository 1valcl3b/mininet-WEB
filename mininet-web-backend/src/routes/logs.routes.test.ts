import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { app, createProject, createUser, request } from "@/test/support.ts";

describe("GET /api/logs", () => {
  it("registra as ações do usuário, da mais recente para a mais antiga", async () => {
    const user = await createUser("auditoria");
    const project = await createProject(user);

    await request(app)
      .put(`/api/projects/${project.id}`)
      .set(user.headers)
      .set("Content-Type", "application/json")
      .send({ name: "Renomeado" });

    const response = await request(app).get("/api/logs?limit=20").set(user.headers);
    const actions = response.body.logs.map((log: { action: string }) => log.action);

    assert.equal(response.status, 200);
    assert.deepEqual(actions.slice(0, 2), ["project.updated", "project.created"]);
    assert.deepEqual(response.body.logs[0].details, { fields: ["name"] });
  });

  it("valida o limite (400) e exige token (401)", async () => {
    const user = await createUser("auditoria-limite");

    assert.equal((await request(app).get("/api/logs?limit=1000").set(user.headers)).status, 400);
    assert.equal((await request(app).get("/api/logs")).status, 401);
  });
});
