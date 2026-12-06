import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { app, request } from "@/test/support.ts";

describe("POST /api/topology/plan", () => {
  it("calcula o plano de endereçamento e o topo.py sem autenticação", async () => {
    const response = await request(app)
      .post("/api/topology/plan")
      .set("Content-Type", "application/json")
      .send({
        version: 1,
        nodes: [
          { id: "host-1", type: "host", x: 0, y: 0 },
          { id: "router-1", type: "router", x: 0, y: 0 },
          { id: "host-2", type: "host", x: 0, y: 0 },
        ],
        links: [{ source: "host-1", target: "router-1" }, { source: "router-1", target: "host-2" }],
      });

    assert.equal(response.status, 200);
    assert.deepEqual(response.body.plan.networks.map((network: { subnet: string }) => network.subnet), [
      "10.0.1.0/24",
      "10.0.2.0/24",
    ]);
    assert.match(response.body.python, /class LinuxRouter\(Node\)/);
  });

  it("recusa topologia vazia e formato inválido (400)", async () => {
    const empty = await request(app)
      .post("/api/topology/plan")
      .set("Content-Type", "application/json")
      .send({ version: 1, nodes: [], links: [] });

    const invalid = await request(app)
      .post("/api/topology/plan")
      .set("Content-Type", "application/json")
      .send({ version: 2, nodes: "nenhum" });

    assert.equal(empty.status, 400);
    assert.equal(invalid.status, 400);
  });
});
