import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { generateManagedPython, validateTopology } from "./topology.js";

const topology = {
  version: 1,
  nodes: [
    { id: "host-1", type: "host", x: 30, y: 40 },
    { id: "switch-1", type: "switch", x: 180, y: 40 },
  ],
  links: [{ source: "host-1", target: "switch-1" }],
};

describe("topology service", () => {
  it("gera script Mininet gerenciado a partir da topologia validada", () => {
    const source = generateManagedPython(topology);
    assert.match(source, /self\.addHost\('host_1', cls=Host\)/);
    assert.match(source, /self\.addSwitch\('switch_1', cls=OVSSwitch, failMode='standalone'\)/);
    assert.match(source, /self\.addLink\('host_1', 'switch_1'\)/);
    assert.match(source, /signal\.signal\(signal\.SIGTERM, handle_stop\)/);
    assert.doesNotMatch(source, /from mininet\.cli import CLI/);
    assert.match(source, /print\('MININET_WEB_READY ' \+ json\.dumps\(nodes\), flush=True\)/);
  });

  it("rejeita identificadores e enlaces inválidos antes de gerar código", () => {
    assert.throws(() => validateTopology({
      ...topology,
      nodes: [{ id: "host; import os", type: "host", x: 0, y: 0 }],
      links: [],
    }), /Formato de topologia inválido/);
    assert.throws(() => validateTopology({
      ...topology,
      links: [{ source: "host-1", target: "missing" }],
    }), /Formato de topologia inválido/);
  });
});