import HttpError from "@/errors/HttpError.ts";
import { topologySchema, type Topology } from "@/schemas/topology.schema.ts";
import { mininetName, planAddressing, type AddressPlan } from "@/services/addressing.ts";

export { mininetName };

const MAX_NODES = 200;
const MAX_LINKS = 500;

/** Linha que o topo.py imprime quando a rede está provisionada, seguida de {nome: pid}. */
export const RUNTIME_READY_MARKER = "MININET_WEB_READY";


/**
 * NAT do Mininet-WEB. Diferente do NAT do Mininet (que roda na máquina, edita /etc/network/interfaces
 * e reinicia o network-manager), este fica no próprio namespace e fala com a máquina por um par veth.
 * Na máquina só entram o veth e três regras de iptables marcadas "mininet-web", desfeitas ao parar.
 */
const NAT_CLASS = [
  "def on_host(*command):",
  '    """Roda um comando na máquina (fora dos namespaces da rede)."""',
  "    return subprocess.run(command, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, text=True, check=False)",
  "",
  "",
  "class NAT(Node):",
  '    """Saída para a internet: mascara a rede no próprio namespace e sai pela máquina por um veth."""',
  "",
  "    def config(self, uplink=None, routes=(), **params):",
  "        super().config(**params)",
  "        self.uplink = uplink",
  "        self.forward_was = None",
  "        if not uplink:",
  "            return",
  "        link, host_ip, nat_ip = uplink",
  "        self.release()  # restos de uma execução que caiu",
  "        commands = [",
  "            ('ip', 'link', 'add', link, 'type', 'veth', 'peer', 'name', 'wan0', 'netns', str(self.pid)),",
  "            ('ip', 'addr', 'add', host_ip + '/30', 'dev', link),",
  "            ('ip', 'link', 'set', link, 'up'),",
  "        ] + [('iptables', '-t', table, '-I', chain) + rule for table, chain, rule in self.rules()]",
  "        for command in commands:",
  "            result = on_host(*command)",
  "            if result.returncode:",
  "                print(f'*** NAT {self.name}: falhou {\" \".join(command)}: {result.stderr.strip()}', flush=True)",
  "        with open('/proc/sys/net/ipv4/ip_forward') as state:",
  "            if state.read().strip() == '0':",
  "                self.forward_was = '0'",
  "                on_host('sysctl', '-w', 'net.ipv4.ip_forward=1')",
  "        self.cmd(f'ip addr add {nat_ip}/30 dev wan0')",
  "        self.cmd('ip link set wan0 up')",
  "        self.cmd(f'ip route add default via {host_ip}')",
  "        self.cmd('sysctl -w net.ipv4.ip_forward=1')",
  "        self.cmd('iptables -t nat -A POSTROUTING -o wan0 -j MASQUERADE')",
  "        for destination, gateway in routes:",
  "            self.cmd(f'ip route add {destination} via {gateway}')",
  "",
  "    def rules(self):",
  '        """Regras na máquina: aceitar o tráfego do veth e mascarar o único IP do NAT."""',
  "        link, _host_ip, nat_ip = self.uplink",
  "        tag = ('-m', 'comment', '--comment', 'mininet-web')",
  "        return [",
  "            ('nat', 'POSTROUTING', ('-s', nat_ip + '/32') + tag + ('-j', 'MASQUERADE')),",
  "            ('filter', 'FORWARD', ('-i', link) + tag + ('-j', 'ACCEPT')),",
  "            ('filter', 'FORWARD', ('-o', link, '-m', 'conntrack', '--ctstate', 'RELATED,ESTABLISHED') + tag + ('-j', 'ACCEPT')),",
  "        ]",
  "",
  "    def release(self):",
  '        """Desfaz tudo o que o NAT colocou na máquina."""',
  "        for table, chain, rule in self.rules():",
  "            for _ in range(10):",
  "                if on_host('iptables', '-t', table, '-D', chain, *rule).returncode:",
  "                    break",
  "        on_host('ip', 'link', 'del', self.uplink[0])",
  "        if self.forward_was:",
  "            on_host('sysctl', '-w', 'net.ipv4.ip_forward=' + self.forward_was)",
  "",
  "    def terminate(self):",
  "        if self.uplink:",
  "            self.release()",
  "        super().terminate()",
];

/** DNS dentro dos nós: o 127.0.0.53 do systemd-resolved não existe nos namespaces. */
const DNS_HELPER = [
  "def share_dns(net):",
  '    """Dá aos nós um resolv.conf com os servidores DNS reais da máquina (só no namespace deles)."""',
  "    servers = []",
  "    for path in ('/etc/resolv.conf', '/run/systemd/resolve/resolv.conf'):",
  "        try:",
  "            with open(path) as source:",
  "                for line in source:",
  "                    parts = line.split()",
  "                    usable = len(parts) > 1 and parts[0] == 'nameserver' and '.' in parts[1]",
  "                    if usable and not parts[1].startswith('127.') and parts[1] not in servers:",
  "                        servers.append(parts[1])",
  "        except OSError:",
  "            pass",
  "    handle, resolver = tempfile.mkstemp(prefix='mininet-web-resolv-', suffix='.conf')",
  "    with os.fdopen(handle, 'w') as target:",
  "        target.write(''.join(f'nameserver {server}\\n' for server in servers or ['1.1.1.1', '8.8.8.8']))",
  "    os.chmod(resolver, 0o644)",
  "    for node in net.hosts:",
  "        node.cmd(f'mount --bind {resolver} /etc/resolv.conf')",
  "    return resolver",
];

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
  const uplinkOf = new Map(addressing.uplinks.map((uplink) => [uplink.natId, uplink]));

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
    "import tempfile",
    "import threading",
    "import time",
    "",
    "from mininet.cli import CLI",
    "from mininet.log import setLogLevel",
    "from mininet.net import Mininet",
    "from mininet.node import Host, Node, OVSSwitch",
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
    ...NAT_CLASS,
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
    for (const uplink of addressing.uplinks) {
      lines.push(`        #   ${uplink.subnet.padEnd(15)}  internet: ${name(uplink.natId)} <-> máquina (${uplink.hostInterface})`);
    }
    for (const warning of addressing.warnings) lines.push(`        # Aviso: ${warning}`);
  }

  for (const node of topology.nodes) {
    const nodeName = name(node.id);
    const planned = plannedNode.get(node.id);
    if (node.type === "switch") {
      lines.push(`        self.addSwitch(${py(nodeName)}, cls=OVSSwitch, failMode='standalone')`);
    } else if (node.type === "nat") {
      const uplink = uplinkOf.get(node.id)!;
      const routes = routesByRouter.get(node.id) ?? [];
      const wan = [uplink.hostInterface, uplink.hostAddress, uplink.natAddress].map(py).join(", ");
      lines.push(`        self.addNode(${py(nodeName)}, cls=NAT, ip=None, uplink=(${wan}), routes=[${routes.join(", ")}])`);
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
    ...DNS_HELPER,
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
    "    resolver = None",
    "    try:",
    "        net.start()",
    ...(addressing.uplinks.length ? ["        resolver = share_dns(net)"] : []),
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
    "            if resolver:",
    "                os.unlink(resolver)",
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
