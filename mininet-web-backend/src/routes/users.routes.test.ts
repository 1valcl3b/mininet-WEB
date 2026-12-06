import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { app, createUser, PASSWORD, request, unique } from "@/test/support.ts";

describe("POST /api/users", () => {
  it("cadastra em minúsculas, devolve token e nunca o hash da senha", async () => {
    const username = unique("Ana");

    const response = await request(app)
      .post("/api/users")
      .set("Content-Type", "application/json")
      .send({ username, password: PASSWORD });

    assert.equal(response.status, 201);
    assert.equal(response.body.user.username, username.toLowerCase());
    assert.equal(response.body.token.split(".").length, 3);
    assert.equal(response.body.user.passwordHash, undefined);
    assert.ok(!JSON.stringify(response.body).includes(PASSWORD));
  });

  it("recusa usuário já cadastrado, sem diferenciar maiúsculas (409)", async () => {
    const user = await createUser("duplicado");

    const response = await request(app)
      .post("/api/users")
      .set("Content-Type", "application/json")
      .send({ username: user.username.toUpperCase(), password: PASSWORD });

    assert.equal(response.status, 409);
  });

  it("valida os campos e lista os problemas (400)", async () => {
    const response = await request(app)
      .post("/api/users")
      .set("Content-Type", "application/json")
      .send({ username: "x", password: "1" });

    assert.equal(response.status, 400);
    assert.ok(Array.isArray(response.body.issues));
    assert.ok(response.body.issues.length >= 2);
  });

  it("recusa campo que o schema não declara (400)", async () => {
    const response = await request(app)
      .post("/api/users")
      .set("Content-Type", "application/json")
      .send({ username: unique("extra"), password: PASSWORD, id: "outro-id" });

    assert.equal(response.status, 400);
  });

  it("exige corpo JSON (415)", async () => {
    const response = await request(app)
      .post("/api/users")
      .set("Content-Type", "text/plain")
      .send("username=ana");

    assert.equal(response.status, 415);
  });

  it("responde 400 para JSON malformado", async () => {
    const response = await request(app)
      .post("/api/users")
      .set("Content-Type", "application/json")
      .send("{ username: ");

    assert.equal(response.status, 400);
  });
});

describe("GET /api/users/me", () => {
  it("devolve o usuário do token", async () => {
    const user = await createUser("me");

    const response = await request(app).get("/api/users/me").set(user.headers);

    assert.equal(response.status, 200);
    assert.equal(response.body.user.id, user.id);
  });

  it("exige token (401) e recusa token adulterado (401)", async () => {
    assert.equal((await request(app).get("/api/users/me")).status, 401);
    assert.equal((await request(app).get("/api/users/me").set("Authorization", "Bearer a.b.c")).status, 401);
  });
});
