import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { planAddressing } from "@/services/addressing.ts";
import { topo } from "@/test/topologies.ts";

describe("endereçamento automático", () => {
  it("um roteador entre duas redes: sub-redes, IPs e gateways", () => {
    const plan = planAddressing(topo(
      ["host-1", "host-2", "switch-1", "router-1", "switch-2", "host-3"],
      ["host-1 switch-1", "host-2 switch-1", "switch-1 router-1", "router-1 switch-2", "switch-2 host-3"],
    ));

    assert.deepEqual(plan.networks.map((n) => [n.subnet, n.gateway, n.members]), [
      ["10.0.1.0/24", "10.0.1.1", ["host-1", "host-2", "switch-1"]],
      ["10.0.2.0/24", "10.0.2.1", ["switch-2", "host-3"]],
    ]);
    assert.deepEqual(plan.interfaces.map((i) => i.address), ["10.0.1.1/24", "10.0.2.1/24"]);
    const byId = new Map(plan.nodes.map((n) => [n.id, n]));
    assert.equal(byId.get("host-1")!.address, "10.0.1.10/24");
    assert.equal(byId.get("host-2")!.address, "10.0.1.11/24");
    assert.equal(byId.get("host-3")!.address, "10.0.2.10/24");
    assert.equal(byId.get("host-3")!.gateway, "10.0.2.1");
    assert.equal(byId.get("switch-1")!.address, null);
    assert.deepEqual(plan.routes, [], "redes diretamente ligadas dispensam rotas");
  });

  it("cadeia de roteadores: enlaces /30 e rotas pelo próximo salto", () => {
    const plan = planAddressing(topo(
      ["host-1", "router-1", "router-2", "router-3", "host-2"],
      ["host-1 router-1", "router-1 router-2", "router-2 router-3", "router-3 host-2"],
    ));

    assert.deepEqual(plan.networks.map((n) => n.subnet), ["10.0.1.0/24", "10.0.2.0/24", "172.16.0.0/30", "172.16.0.4/30"]);
    const routes = plan.routes.map((r) => `${r.routerId}: ${r.destination} via ${r.via}`);
    assert.deepEqual(routes, [
      "router-1: 10.0.2.0/24 via 172.16.0.2",
      "router-1: 172.16.0.4/30 via 172.16.0.2",
      "router-2: 10.0.1.0/24 via 172.16.0.1",
      "router-2: 10.0.2.0/24 via 172.16.0.6",
      "router-3: 10.0.1.0/24 via 172.16.0.5",
      "router-3: 172.16.0.0/30 via 172.16.0.5",
    ]);
  });

  it("rede sem roteador recebe endereços, mas não tem gateway", () => {
    const plan = planAddressing(topo(["host-1", "switch-1", "host-2"], ["host-1 switch-1", "host-2 switch-1"]));
    assert.equal(plan.networks[0]!.gateway, null);
    assert.equal(plan.nodes[0]!.address, "10.0.1.10/24");
    assert.equal(plan.nodes[0]!.gateway, null);
  });

  it("NAT: rota padrão nos roteadores, rotas de volta no NAT e saída /30 para a máquina", () => {
    const plan = planAddressing(topo(
      ["host-1", "router-1", "nat-1", "host-2"],
      ["host-1 router-1", "router-1 nat-1", "host-2 nat-1"],
    ));
    const routes = plan.routes.map((r) => `${r.routerId}: ${r.destination} via ${r.via}`);
    assert.deepEqual(routes, [
      "router-1: 10.0.2.0/24 via 172.16.0.2",
      "router-1: default via 172.16.0.2",
      "nat-1: 10.0.1.0/24 via 172.16.0.1",
    ]);
    assert.deepEqual(plan.uplinks, [{
      natId: "nat-1", hostInterface: "mnweb-nat1", subnet: "172.16.255.0/30", hostAddress: "172.16.255.1", natAddress: "172.16.255.2",
    }]);
    const byId = new Map(plan.nodes.map((n) => [n.id, n]));
    assert.equal(byId.get("host-2")!.gateway, "10.0.2.1", "sem roteador na rede, o NAT é o gateway");
  });

  it("numa rede com roteador e NAT, o gateway dos hosts é o roteador", () => {
    const plan = planAddressing(topo(
      ["host-1", "switch-1", "nat-1", "router-1"],
      ["host-1 switch-1", "nat-1 switch-1", "router-1 switch-1"],
    ));
    assert.equal(plan.networks[0]!.gateway, "10.0.1.2");
    assert.deepEqual(plan.routes.map((r) => `${r.routerId}: ${r.destination} via ${r.via}`), ["router-1: default via 10.0.1.1"]);
  });

  it("avisa quando um roteador tem dois enlaces com a mesma rede", () => {
    const plan = planAddressing(topo(
      ["router-1", "switch-1", "switch-2"],
      ["switch-1 switch-2", "router-1 switch-1", "router-1 switch-2"],
    ));
    assert.deepEqual(plan.interfaces.map((i) => i.address), ["10.0.1.1/24", null]);
    assert.match(plan.warnings[0]!, /router_1 tem mais de um enlace/);
  });
});
