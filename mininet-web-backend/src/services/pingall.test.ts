import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { planAddressing } from "@/services/addressing.ts";
import { pingTargets, summarizePings } from "@/services/pingall.ts";
import { topo } from "@/test/topologies.ts";

describe("pingall", () => {
  it("alvos: hosts pelo IP, roteadores e NAT pela primeira interface, switches fora", () => {
    const topology = topo(
      ["host-1", "switch-1", "router-1", "nat-1", "host-2"],
      ["host-1 switch-1", "switch-1 router-1", "router-1 nat-1", "nat-1 host-2"],
    );
    const running = topology.nodes.map((node, index) => ({ id: node.id, name: node.id, type: node.type, pid: 100 + index }));
    const targets = pingTargets(planAddressing(topology), running);
    assert.deepEqual(targets.map((t) => `${t.id} ${t.address}`), [
      "host-1 10.0.1.10",
      "router-1 10.0.1.1",
      "nat-1 172.16.0.2",
      "host-2 10.0.2.10",
    ]);
  });
});

describe("resultado do pingall", () => {
  const targets = ["h1", "h2", "h3", "h4"].map((name) => ({ id: name, name, address: "10.0.0.1" }));
  const pairs = targets.flatMap((source) => targets.filter((t) => t !== source).map((target) => ({ source, target })));
  const run = (works: (a: string, b: string) => boolean) =>
    Object.fromEntries(summarizePings(targets, pairs, pairs.map(({ source, target }) => works(source.name, target.name)))
      .devices.map((d) => [d.name, d.status]));

  it("um host caído fica vermelho e não deixa os outros amarelos", () => {
    assert.deepEqual(run((a, b) => a !== "h4" && b !== "h4"), { h1: "ok", h2: "ok", h3: "ok", h4: "fail" });
  });

  it("duas ilhas que não se enxergam ficam amarelas", () => {
    const island = (name: string) => (name === "h1" || name === "h2" ? 1 : 2);
    assert.deepEqual(run((a, b) => island(a) === island(b)), { h1: "partial", h2: "partial", h3: "partial", h4: "partial" });
  });
});
