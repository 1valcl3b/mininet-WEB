import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { app, createUser, PASSWORD, request, unique } from "@/test/support.ts";

describe("POST /api/signin", () => {
  it("autentica sem diferenciar maiúsculas e devolve um JWT", async () => {
    const user = await createUser("signin");

    const response = await request(app)
      .post("/api/signin")
      .set("Content-Type", "application/json")
      .send({ username: user.username.toUpperCase(), password: PASSWORD });

    assert.equal(response.status, 200);
    assert.equal(response.body.user.id, user.id);
    assert.equal(response.body.token.split(".").length, 3);
    assert.equal(response.body.user.passwordHash, undefined);
  });

  it("responde igual para senha errada e para usuário inexistente (401)", async () => {
    const user = await createUser("signin-erro");

    const wrongPassword = await request(app)
      .post("/api/signin")
      .set("Content-Type", "application/json")
      .send({ username: user.username, password: "senha-que-nao-e-a-dele" });

    const missingUser = await request(app)
      .post("/api/signin")
      .set("Content-Type", "application/json")
      .send({ username: unique("ninguem"), password: PASSWORD });

    assert.equal(wrongPassword.status, 401);
    assert.equal(missingUser.status, 401);
    assert.deepEqual(wrongPassword.body, missingUser.body);
  });

  it("trata senha curta como 401, e não como erro de validação", async () => {
    const user = await createUser("signin-curta");

    const response = await request(app)
      .post("/api/signin")
      .set("Content-Type", "application/json")
      .send({ username: user.username, password: "123" });

    assert.equal(response.status, 401);
  });

  it("recusa corpo sem usuário ou senha (400)", async () => {
    const response = await request(app)
      .post("/api/signin")
      .set("Content-Type", "application/json")
      .send({ username: "ana" });

    assert.equal(response.status, 400);
  });
});
