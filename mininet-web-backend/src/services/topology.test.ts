import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { generateTopologyScript, validateTopology } from "@/services/topology.ts";
import { simple, topo } from "@/test/topologies.ts";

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
