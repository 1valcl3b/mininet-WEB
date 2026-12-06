import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { app, request } from "@/test/support.ts";

describe("GET /api/components", () => {
  it("lista os componentes da paleta sem autenticação", async () => {
    const response = await request(app).get("/api/components");

    assert.equal(response.status, 200);
    assert.deepEqual(response.body.map((component: { type: string }) => component.type), [
      "host", "switch", "controller", "router", "nat",
    ]);
  });
});

describe("GET /api/docs.json", () => {
  it("expõe a especificação OpenAPI", async () => {
    const response = await request(app).get("/api/docs.json");

    assert.equal(response.status, 200);
    assert.equal(response.body.openapi, "3.0.3");
  });
});

describe("CORS e rotas inexistentes", () => {
  it("bloqueia origens que não foram configuradas", async () => {
    const response = await request(app).get("/api/health").set("Origin", "https://example.test");

    assert.equal(response.status, 403);
  });

  it("aceita a origem do Live Server", async () => {
    const response = await request(app).get("/api/health").set("Origin", "http://127.0.0.1:5500");

    assert.equal(response.status, 200);
    assert.equal(response.headers["access-control-allow-origin"], "http://127.0.0.1:5500");
  });

  it("responde 404 em JSON para rota inexistente", async () => {
    const response = await request(app).get("/rota-que-nao-existe");

    assert.equal(response.status, 404);
    assert.equal(typeof response.body.error, "string");
  });
});
