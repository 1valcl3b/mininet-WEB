import HttpError from "../errors/HttpError.js";
import { topologySchema, type Topology } from "../schemas/topology.schema.js";
import { mininetName, planAddressing, type AddressPlan } from "./addressing.js";

export { mininetName };

const MAX_NODES = 200;
const MAX_LINKS = 500;

/** Linha que o topo.py imprime quando a rede está provisionada, seguida de {nome: pid}. */
export const RUNTIME_READY_MARKER = "MININET_WEB_READY";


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

/** Texto Python entre aspas simples (os valores já vêm validados: nomes e endereços). */
function py(value: string): string {
  return `'${value}'`;
}

/**
 * Gera o topo.py da topologia, com endereçamento e rotas automáticos.
 * O mesmo arquivo serve para os dois usos:
 *   sudo python3 topo.py            -> sobe a rede e abre o CLI do Mininet
 *   python3 topo.py --managed       -> modo do Mininet-WEB (o agente root executa)
 */
export function generateTopologyScript(value: unknown, plan?: AddressPlan): string {
  const topology = validateTopology(value);
  const addressing = plan ?? planAddressing(topology);
  const name = (id: string) => mininetName(id);
  const switches = topology.nodes.filter((node) => node.type === "switch").map((node) => name(node.id));
  const plannedNode = new Map(addressing.nodes.map((node) => [node.id, node]));
  const routesByRouter = new Map<string, string[]>();
  for (const route of addressing.routes) {
    const routes = routesByRouter.get(route.routerId) ?? [];
    routes.push(`(${py(route.destination)}, ${py(route.via)})`);
    routesByRouter.set(route.routerId, routes);
  }
  const interfaceAddress = new Map(addressing.interfaces.map((item) => [`${item.linkIndex}|${item.nodeId}`, item.address]));

  const lines = [
    "#!/usr/bin/env python3",
    '"""Topologia gerada pelo Mininet-WEB.',
    "",
    "Rodar à parte:     sudo python3 topo.py            (sobe a rede e abre o CLI do Mininet)",
    "Pelo Mininet-WEB:  python3 topo.py --managed       (executado pelo agente root)",
    '"""',
    "import json",
    "import os",
    "import signal",
    "import subprocess",
    "import sys",
    "import threading",
    "import time",
    "",
    "from mininet.cli import CLI",
    "from mininet.log import setLogLevel",
    "from mininet.net import Mininet",
    "from mininet.node import Host, Node, OVSSwitch",
    "from mininet.nodelib import NAT",
    "from mininet.topo import Topo",
    "",
    "",
    "class LinuxRouter(Node):",
    '    """Roteador Linux: um nó com encaminhamento IP ligado e rotas estáticas."""',
    "",
    "    def config(self, routes=(), **params):",
    "        super().config(**params)",
    "        self.cmd('sysctl -w net.ipv4.ip_forward=1')",
    "        for destination, gateway in routes:",
    "            self.cmd(f'ip route add {destination} via {gateway}')",
    "",
    "    def terminate(self):",
    "        self.cmd('sysctl -w net.ipv4.ip_forward=0')",
    "        super().terminate()",
    "",
    "",
    "class GeneratedTopology(Topo):",
    "    def build(self):",
  ];

  if (addressing.networks.length) {
    lines.push("        # Redes (endereçamento automático do Mininet-WEB):");
    for (const network of addressing.networks) {
      const who = network.kind === "p2p"
        ? network.routers.map(name).join(" <-> ")
        : network.members.map(name).join(", ");
      const gateway = network.gateway ? `  gateway ${network.gateway}` : network.kind === "lan" ? "  (sem roteador)" : "";
      lines.push(`        #   ${network.subnet.padEnd(15)}${gateway}  ${who}`);
    }
    for (const warning of addressing.warnings) lines.push(`        # Aviso: ${warning}`);
  }

  for (const node of topology.nodes) {
    const nodeName = name(node.id);
    const planned = plannedNode.get(node.id);
    if (node.type === "switch") {
      lines.push(`        self.addSwitch(${py(nodeName)}, cls=OVSSwitch, failMode='standalone')`);
    } else if (node.type === "nat") {
      lines.push(`        self.addNode(${py(nodeName)}, cls=NAT, ip=None)`);
    } else if (node.type === "router") {
      const routes = routesByRouter.get(node.id) ?? [];
      lines.push(`        self.addNode(${py(nodeName)}, cls=LinuxRouter, ip=None, routes=[${routes.join(", ")}])`);
    } else {
      if (node.type === "controller") lines.push("        # mininet-web-type: controller");
      const ip = planned?.address ? py(planned.address) : "None";
      const route = planned?.gateway ? `, defaultRoute=${py(`via ${planned.gateway}`)}` : "";
      lines.push(`        self.addHost(${py(nodeName)}, cls=Host, ip=${ip}${route})`);
    }
  }

  topology.links.forEach((link, index) => {
    const params = [
      ["params1", interfaceAddress.get(`${index}|${link.source}`)],
      ["params2", interfaceAddress.get(`${index}|${link.target}`)],
    ].filter(([, address]) => address).map(([key, address]) => `${key}={'ip': ${py(address!)}}`);
    lines.push(`        self.addLink(${[py(name(link.source)), py(name(link.target)), ...params].join(", ")})`);
  });

  lines.push(
    "",
    "",
    "def run(managed):",
    "    net = Mininet(topo=GeneratedTopology(), controller=None)",
    "",
    "    def handle_stop(_signum, _frame):",
    "        # Só o primeiro pedido interrompe; os seguintes não podem cortar o net.stop() no meio.",
    "        for stop_signal in (signal.SIGTERM, signal.SIGHUP, signal.SIGINT):",
    "            signal.signal(stop_signal, signal.SIG_IGN)",
    "        raise KeyboardInterrupt()",
    "",
    "    signal.signal(signal.SIGTERM, handle_stop)",
    "    signal.signal(signal.SIGHUP, handle_stop)",
    "    if managed:",
    "        # Executado pelo Mininet-WEB: fechar o stdin também encerra a rede.",
    "        def watch_stdin():",
    "            sys.stdin.read()",
    "            os.kill(os.getpid(), signal.SIGTERM)",
    "        threading.Thread(target=watch_stdin, daemon=True).start()",
    "    try:",
    "        net.start()",
    "        if managed:",
    "            nodes = {node.name: node.pid for node in net.hosts + net.switches}",
    `            print('${RUNTIME_READY_MARKER} ' + json.dumps(nodes), flush=True)`,
    "            while True:",
    "                time.sleep(1)",
    "        else:",
    "            CLI(net)",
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
    "    run('--managed' in sys.argv)",
    "",
  );
  return lines.join("\n");
}
