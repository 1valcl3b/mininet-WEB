const assert = require("node:assert/strict");
const test = require("node:test");
const { createServer, generateManagedPython, validateTopology } = require("../server.js");

const sampleTopology = {
    version: 1,
    nodes: [
        { id: "host-1", type: "host" },
        { id: "switch-1", type: "switch" },
        { id: "router-1", type: "router" },
        { id: "nat-1", type: "nat" },
        { id: "controller-1", type: "controller" }
    ],
    links: [{ source: "host-1", target: "switch-1" }]
};

test("validates and generates managed Mininet Python", () => {
    const source = generateManagedPython(sampleTopology);

    assert.match(source, /self\.addHost\('host_1', cls=Host\)/);
    assert.match(source, /self\.addSwitch\('switch_1', cls=OVSSwitch, failMode='standalone'\)/);
    assert.match(source, /self\.addNode\('router_1', cls=Node\)/);
    assert.match(source, /self\.addNode\('nat_1', cls=NAT\)/);
    assert.match(source, /# mininet-web-type: controller/);
    assert.match(source, /signal\.signal\(signal\.SIGTERM, handle_stop\)/);
    assert.match(source, /raise KeyboardInterrupt\(\)/);
    assert.match(source, /finally:\n        try:\n            net\.stop\(\)/);
    assert.match(source, /subprocess\.run\(\['ovs-vsctl', '--if-exists', 'del-br', bridge\], check=False\)/);
    assert.match(source, /for bridge in \["switch_1"\]:/);
    assert.doesNotMatch(source, /from mininet\.cli import CLI/);
});

test("rejects invalid and unsafe topology data", () => {
    assert.throws(() => validateTopology({ ...sampleTopology, nodes: [] }), /deve ter/);
    assert.throws(() => validateTopology({
        ...sampleTopology,
        nodes: [{ id: "host-1", type: "unknown" }],
        links: []
    }), /nó inválido/);
    assert.throws(() => validateTopology({
        ...sampleTopology,
        nodes: [{ id: "node; import os", type: "host" }],
        links: []
    }), /Identificador/);
    assert.throws(() => validateTopology({
        ...sampleTopology,
        links: [{ source: "host-1", target: "missing" }]
    }), /nós inválidos/);
    assert.throws(() => validateTopology({
        ...sampleTopology,
        links: [
            { source: "host-1", target: "switch-1" },
            { source: "switch-1", target: "host-1" }
        ]
    }), /Enlace duplicado/);
});

test("serves components and runtime status only from loopback origins", async t => {
    const server = createServer();
    await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
    t.after(() => new Promise(resolve => server.close(resolve)));
    const baseUrl = `http://127.0.0.1:${server.address().port}`;

    const componentsResponse = await fetch(`${baseUrl}/components`, {
        headers: { Origin: "http://localhost:5500" }
    });
    assert.equal(componentsResponse.status, 200);
    assert.deepEqual((await componentsResponse.json()).map(component => component.type), [
        "host", "switch", "controller", "router", "nat"
    ]);

    const statusResponse = await fetch(`${baseUrl}/topology/status`);
    assert.equal((await statusResponse.json()).status, "stopped");

    const deniedResponse = await fetch(`${baseUrl}/topology/status`, {
        headers: { Origin: "https://example.com" }
    });
    assert.equal(deniedResponse.status, 403);
});