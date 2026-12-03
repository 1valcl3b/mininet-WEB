import HttpError from "../errors/HttpError.js";
import { topologySchema, type Topology } from "../schemas/topology.schema.js";

const MAX_NODES = 200;
const MAX_LINKS = 500;

export function validateTopology(value: unknown): Topology {
  const parsed = topologySchema.safeParse(value);
  if (!parsed.success) {
    throw new HttpError("Formato de topologia inválido.", 400, parsed.error.issues.map((issue) => ({
      path: issue.path.map((part) =>
        typeof part === "string" || typeof part === "number" ? part : String(part),
      ),
      message: issue.message,
    })));
  }
  if (parsed.data.nodes.length < 1 || parsed.data.nodes.length > MAX_NODES || parsed.data.links.length > MAX_LINKS) {
    throw new HttpError(`A topologia deve ter de 1 a ${MAX_NODES} nós e no máximo ${MAX_LINKS} enlaces.`, 400);
  }

  const namesById = new Map<string, string>();
  const names = new Set<string>();
  for (const node of parsed.data.nodes) {
    if (!/^[A-Za-z_][A-Za-z0-9_-]*$/.test(node.id)) {
      throw new HttpError(`Identificador de nó inválido: ${node.id}.`, 400);
    }
    const name = node.id.replace(/[^A-Za-z0-9_]/g, "_");
    if (!/^[A-Za-z_]/.test(name) || names.has(name)) {
      throw new HttpError(`Identificador de nó inválido ou duplicado: ${node.id}.`, 400);
    }
    names.add(name);
    namesById.set(node.id, name);
  }

  const pairs = new Set<string>();
  for (const link of parsed.data.links) {
    const source = namesById.get(link.source);
    const target = namesById.get(link.target);
    if (!source || !target || source === target) {
      throw new HttpError(`O enlace ${link.source} -> ${link.target} referencia nós inválidos.`, 400);
    }
    const pair = [source, target].sort().join("\0");
    if (pairs.has(pair)) throw new HttpError(`Enlace duplicado: ${source} -> ${target}.`, 400);
    pairs.add(pair);
  }
  return parsed.data;
}

export function generateManagedPython(value: unknown): string {
  const topology = validateTopology(value);
  const names = topology.nodes.map((node) => ({
    name: node.id.replace(/[^A-Za-z0-9_]/g, "_"),
    type: node.type,
  }));
  const nameById = new Map(topology.nodes.map((node, index) => [node.id, names[index]!.name]));
  const switches = names.filter((node) => node.type === "switch").map((node) => node.name);
  const lines = [
    "#!/usr/bin/env python3",
    "import subprocess",
    "import signal",
    "import time",
    "from mininet.log import setLogLevel",
    "from mininet.net import Mininet",
    "from mininet.node import Host, Node, OVSSwitch",
    "from mininet.nodelib import NAT",
    "from mininet.topo import Topo",
    "",
    "",
    "class GeneratedTopology(Topo):",
    "    def build(self):",
  ];

  for (const { name, type } of names) {
    if (type === "switch") {
      lines.push(`        self.addSwitch('${name}', cls=OVSSwitch, failMode='standalone')`);
    } else if (type === "nat") {
      lines.push(`        self.addNode('${name}', cls=NAT)`);
    } else if (type === "router") {
      lines.push(`        self.addNode('${name}', cls=Node)`);
    } else {
      if (type === "controller") lines.push("        # mininet-web-type: controller");
      lines.push(`        self.addHost('${name}', cls=Host)`);
    }
  }

  for (const link of topology.links) {
    lines.push(`        self.addLink('${nameById.get(link.source)}', '${nameById.get(link.target)}')`);
  }

  lines.push(
    "",
    "",
    "def run():",
    "    net = Mininet(topo=GeneratedTopology(), controller=None)",
    "    def handle_stop(_signum, _frame):",
    "        raise KeyboardInterrupt()",
    "",
    "    signal.signal(signal.SIGTERM, handle_stop)",
    "    try:",
    "        net.start()",
    "        while True:",
    "            time.sleep(1)",
    "    except KeyboardInterrupt:",
    "        pass",
    "    finally:",
    "        try:",
    "            net.stop()",
    "        finally:",
    `            for bridge in ${JSON.stringify(switches)}:`,
    "                subprocess.run(['ovs-vsctl', '--if-exists', 'del-br', bridge], check=False)",
    "",
    "",
    "if __name__ == '__main__':",
    "    setLogLevel('info')",
    "    run()",
    "",
  );
  return lines.join("\n");
}