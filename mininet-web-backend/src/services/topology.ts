import HttpError from "../errors/HttpError.js";
import { topologySchema, type Topology } from "../schemas/topology.schema.js";

const MAX_NODES = 200;
const MAX_LINKS = 500;

/** Linha que o topo.py imprime quando a rede está provisionada, seguida de {nome: pid}. */
export const RUNTIME_READY_MARKER = "MININET_WEB_READY";

/** Nome do nó no Mininet, derivado do id usado no editor. */
export function mininetName(id: string): string {
  return id.replace(/[^A-Za-z0-9_]/g, "_");
}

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
    "import json",
    "import os",
    "import subprocess",
    "import sys",
    "import threading",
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
    "        # Só o primeiro pedido interrompe; os seguintes não podem cortar o net.stop() no meio.",
    "        signal.signal(signal.SIGTERM, signal.SIG_IGN)",
    "        signal.signal(signal.SIGHUP, signal.SIG_IGN)",
    "        signal.signal(signal.SIGINT, signal.SIG_IGN)",
    "        raise KeyboardInterrupt()",
    "",
    "    signal.signal(signal.SIGTERM, handle_stop)",
    "    signal.signal(signal.SIGHUP, handle_stop)",
    "    if '--managed' in sys.argv:",
    "        # Executado pelo Mininet-WEB: fechar o stdin também encerra a rede.",
    "        def watch_stdin():",
    "            sys.stdin.read()",
    "            os.kill(os.getpid(), signal.SIGTERM)",
    "        threading.Thread(target=watch_stdin, daemon=True).start()",
    "    try:",
    "        net.start()",
    "        nodes = {node.name: node.pid for node in net.hosts + net.switches}",
    `        print('${RUNTIME_READY_MARKER} ' + json.dumps(nodes), flush=True)`,
    "        while True:",
    "            time.sleep(1)",
    "    except KeyboardInterrupt:",
    "        pass",
    "    finally:",
    "        for stop_signal in (signal.SIGTERM, signal.SIGHUP, signal.SIGINT):",
    "            signal.signal(stop_signal, signal.SIG_IGN)",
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