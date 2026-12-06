import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { planAddressing } from "./addressing.js";
import { generateTopologyScript, validateTopology } from "./topology.js";

type NodeType = "host" | "switch" | "router" | "controller" | "nat";

/** Monta uma topologia a partir de "a-b" e ids no formato tipo-N. */
function topo(nodes: string[], links: string[]) {
  return validateTopology({
    version: 1,
    nodes: nodes.map((id) => ({ id, type: id.split("-")[0] as NodeType, x: 0, y: 0 })),
    links: links.map((pair) => {
      const [source, target] = pair.split(" ");
      return { source, target };
    }),
  });
}

const simple = {
  version: 1,
  nodes: [
    { id: "host-1", type: "host", x: 30, y: 40 },
    { id: "switch-1", type: "switch", x: 180, y: 40 },
  ],
  links: [{ source: "host-1", target: "switch-1" }],
};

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

describe("topo.py gerado", () => {
  it("usa o roteador Linux com endereços, gateway e rotas do plano", () => {
    const source = generateTopologyScript(topo(
      ["host-1", "router-1", "router-2", "host-2"],
      ["host-1 router-1", "router-1 router-2", "router-2 host-2"],
    ));
    assert.match(source, /class LinuxRouter\(Node\):/);
    assert.match(source, /self\.cmd\('sysctl -w net\.ipv4\.ip_forward=1'\)/);
    assert.match(source, /self\.addHost\('host_1', cls=Host, ip='10\.0\.1\.10\/24', defaultRoute='via 10\.0\.1\.1'\)/);
    assert.match(source, /self\.addNode\('router_1', cls=LinuxRouter, ip=None, routes=\[\('10\.0\.2\.0\/24', '172\.16\.0\.2'\)\]\)/);
    assert.match(source, /self\.addLink\('host_1', 'router_1', params2=\{'ip': '10\.0\.1\.1\/24'\}\)/);
    assert.match(source, /self\.addLink\('router_1', 'router_2', params1=\{'ip': '172\.16\.0\.1\/30'\}, params2=\{'ip': '172\.16\.0\.2\/30'\}\)/);
  });

  it("NAT próprio: veth para a máquina, sem o NAT do Mininet, e DNS para os nós", () => {
    const source = generateTopologyScript(topo(["host-1", "nat-1"], ["host-1 nat-1"]));
    assert.doesNotMatch(source, /from mininet\.nodelib import NAT/);
    assert.match(source, /self\.addNode\('nat_1', cls=NAT, ip=None, uplink=\('mnweb-nat1', '172\.16\.255\.1', '172\.16\.255\.2'\), routes=\[\]\)/);
    assert.match(source, /'--comment', 'mininet-web'/);
    assert.match(source, /resolver = share_dns\(net\)/);
    assert.doesNotMatch(generateTopologyScript(simple), /resolver = share_dns/);
  });

  it("serve para o Mininet-WEB (--managed) e para rodar à parte (CLI)", () => {
    const source = generateTopologyScript(simple);
    assert.match(source, /self\.addSwitch\('switch_1', cls=OVSSwitch, failMode='standalone'\)/);
    assert.match(source, /signal\.signal\(signal\.SIGTERM, handle_stop\)/);
    assert.match(source, /print\('MININET_WEB_READY ' \+ json\.dumps\(nodes\), flush=True\)/);
    assert.match(source, /else:\n\s+CLI\(net\)/);
    assert.match(source, /run\('--managed' in sys\.argv\)/);
  });

  it("rejeita identificadores e enlaces inválidos antes de gerar código", () => {
    assert.throws(() => validateTopology({
      ...simple,
      nodes: [{ id: "host; import os", type: "host", x: 0, y: 0 }],
      links: [],
    }), /Formato de topologia inválido/);
    assert.throws(() => validateTopology({
      ...simple,
      links: [{ source: "host-1", target: "missing" }],
    }), /Formato de topologia inválido/);
  });
});
