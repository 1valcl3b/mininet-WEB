import type { Topology } from "../schemas/topology.schema.js";

/** Nome do nó no Mininet, derivado do id usado no editor. */
export function mininetName(id: string): string {
  return id.replace(/[^A-Za-z0-9_]/g, "_");
}

/*
 * Plano de endereçamento automático, derivado só do desenho.
 *
 * - O roteador é a fronteira entre redes: tirando os roteadores do grafo, cada pedaço que continua
 *   conectado (hosts, switches...) é uma rede local (LAN) e recebe 10.0.N.0/24.
 * - Cada enlace direto entre dois roteadores (ou roteador e NAT) é uma rede de trânsito ponto a ponto e
 *   recebe um /30 em 172.16.0.0/16, fora da faixa 10.x das redes locais.
 * - Numa LAN, os roteadores ficam com os primeiros endereços (.1, .2, ...) e os hosts começam em .10.
 *   O gateway dos hosts é o primeiro roteador da LAN.
 * - Rotas estáticas: para cada roteador, as redes que não estão ligadas a ele são alcançadas pelo
 *   próximo salto do menor caminho (BFS) no grafo de roteadores.
 * - NAT (saída para a internet): é endereçado e roteado como um roteador. Cada roteador ganha uma rota
 *   padrão em direção ao NAT mais próximo, e o NAT fala com a máquina por um enlace /30 em 172.16.255.0/24.
 */

type NodeType = Topology["nodes"][number]["type"];

const LAN_PREFIX = 24;
const P2P_PREFIX = 30;
const FIRST_HOST_OCTET = 10;
const MAX_LANS = 254;
const MAX_ROUTERS_PER_LAN = FIRST_HOST_OCTET - 1;

/** Tipos que recebem IP numa LAN. Switches (OVS standalone) e NAT ficam sem endereço. */
const ADDRESSED_TYPES = new Set<NodeType>(["host", "controller"]);

export interface PlannedNetwork {
  id: string;
  kind: "lan" | "p2p";
  subnet: string;
  /** Nós (não roteadores) que formam a rede. Vazio numa rede ponto a ponto. */
  members: string[];
  /** Roteadores e NATs ligados à rede, na ordem dos endereços (.1, .2...). */
  routers: string[];
  gateway: string | null;
}

export interface PlannedInterface {
  nodeId: string;
  /** Posição do enlace em topology.links. */
  linkIndex: number;
  networkId: string;
  /** Endereço com prefixo (10.0.1.1/24), ou null se não foi possível atribuir. */
  address: string | null;
}

export interface PlannedNode {
  id: string;
  name: string;
  type: NodeType;
  networkId: string | null;
  /** Endereço com prefixo, para hosts. Roteadores usam `interfaces`. */
  address: string | null;
  gateway: string | null;
}

export interface PlannedRoute {
  routerId: string;
  destination: string;
  via: string;
}

/** Ligação de um NAT com a máquina: um par veth com um /30. */
export interface PlannedUplink {
  natId: string;
  /** Nome da ponta do veth que fica na máquina. */
  hostInterface: string;
  subnet: string;
  hostAddress: string;
  natAddress: string;
}

export interface AddressPlan {
  networks: PlannedNetwork[];
  nodes: PlannedNode[];
  interfaces: PlannedInterface[];
  /** Inclui as rotas padrão ("default") em direção ao NAT. */
  routes: PlannedRoute[];
  uplinks: PlannedUplink[];
  warnings: string[];
}

function ip(octets: number[]): string {
  return octets.join(".");
}

function lanOctets(index: number, host: number): number[] {
  return [10, 0, index, host];
}

/** Redes de trânsito: 172.16.0.0 a 172.16.254.255 para enlaces entre roteadores; 172.16.255.x para os NATs. */
const TRANSIT_BASE = [172, 16] as const;
const UPLINK_THIRD_OCTET = 255;
const MAX_P2P = (UPLINK_THIRD_OCTET * 256) / 4;

function p2pOctets(index: number, host: number, firstThirdOctet = 0): number[] {
  const offset = index * 4 + host;
  return [...TRANSIT_BASE, firstThirdOctet + Math.floor(offset / 256), offset % 256];
}

export function planAddressing(topology: Topology): AddressPlan {
  const typeById = new Map(topology.nodes.map((node) => [node.id, node.type]));
  // Roteadores e NATs são nós de camada 3: separam redes e têm um endereço em cada enlace.
  const isRouter = (id: string) => typeById.get(id) === "router" || typeById.get(id) === "nat";
  const warnings: string[] = [];

  // 1. LANs: componentes conexos sem passar por roteadores (union-find).
  const parent = new Map(topology.nodes.map((node) => [node.id, node.id]));
  const find = (id: string): string => {
    let root = id;
    while (parent.get(root) !== root) root = parent.get(root)!;
    parent.set(id, root);
    return root;
  };
  for (const link of topology.links) {
    if (!isRouter(link.source) && !isRouter(link.target)) parent.set(find(link.source), find(link.target));
  }

  const networks: PlannedNetwork[] = [];
  const lanByRoot = new Map<string, PlannedNetwork & { index: number }>();
  const lanByNode = new Map<string, PlannedNetwork & { index: number }>();
  for (const node of topology.nodes) {
    if (isRouter(node.id)) continue;
    const root = find(node.id);
    let lan = lanByRoot.get(root);
    if (!lan) {
      if (lanByRoot.size >= MAX_LANS) throw new Error(`O endereçamento automático suporta até ${MAX_LANS} redes locais.`);
      const index = lanByRoot.size + 1;
      lan = { id: `lan-${index}`, kind: "lan", subnet: `${ip(lanOctets(index, 0))}/${LAN_PREFIX}`, members: [], routers: [], gateway: null, index };
      lanByRoot.set(root, lan);
      networks.push(lan);
    }
    lan.members.push(node.id);
    lanByNode.set(node.id, lan);
  }

  // 2. Interfaces dos roteadores, na ordem dos enlaces (é a ordem em que o Mininet cria eth0, eth1...).
  const interfaces: PlannedInterface[] = [];
  let p2pCount = 0;
  topology.links.forEach((link, linkIndex) => {
    const sourceIsRouter = isRouter(link.source);
    const targetIsRouter = isRouter(link.target);
    if (sourceIsRouter && targetIsRouter) {
      if (p2pCount >= MAX_P2P) throw new Error(`O endereçamento automático suporta até ${MAX_P2P} enlaces entre roteadores.`);
      const index = p2pCount++;
      const network: PlannedNetwork = {
        id: `p2p-${index + 1}`,
        kind: "p2p",
        subnet: `${ip(p2pOctets(index, 0))}/${P2P_PREFIX}`,
        members: [],
        routers: [link.source, link.target],
        gateway: null,
      };
      networks.push(network);
      interfaces.push(
        { nodeId: link.source, linkIndex, networkId: network.id, address: `${ip(p2pOctets(index, 1))}/${P2P_PREFIX}` },
        { nodeId: link.target, linkIndex, networkId: network.id, address: `${ip(p2pOctets(index, 2))}/${P2P_PREFIX}` },
      );
      return;
    }
    if (!sourceIsRouter && !targetIsRouter) return;

    const router = sourceIsRouter ? link.source : link.target;
    const lan = lanByNode.get(sourceIsRouter ? link.target : link.source)!;
    let address: string | null = null;
    if (lan.routers.includes(router)) {
      warnings.push(`${mininetName(router)} tem mais de um enlace com a rede ${lan.subnet}; só o primeiro recebe endereço.`);
    } else if (lan.routers.length >= MAX_ROUTERS_PER_LAN) {
      warnings.push(`A rede ${lan.subnet} tem roteadores demais; ${mininetName(router)} ficou sem endereço nela.`);
    } else {
      lan.routers.push(router);
      address = `${ip(lanOctets(lan.index, lan.routers.length))}/${LAN_PREFIX}`;
    }
    interfaces.push({ nodeId: router, linkIndex, networkId: lan.id, address });
  });

  // Gateway dos hosts: o primeiro roteador da LAN; sem roteador, o NAT.
  for (const lan of lanByRoot.values()) {
    const position = lan.routers.findIndex((id) => typeById.get(id) === "router");
    if (lan.routers.length) lan.gateway = ip(lanOctets(lan.index, (position === -1 ? 0 : position) + 1));
  }

  // 3. Hosts.
  const hostCount = new Map<string, number>();
  const nodes: PlannedNode[] = topology.nodes.map((node) => {
    const lan = lanByNode.get(node.id);
    const planned: PlannedNode = {
      id: node.id,
      name: mininetName(node.id),
      type: node.type,
      networkId: lan?.id ?? null,
      address: null,
      gateway: null,
    };
    if (lan && ADDRESSED_TYPES.has(node.type)) {
      const position = hostCount.get(lan.id) ?? 0;
      hostCount.set(lan.id, position + 1);
      planned.address = `${ip(lanOctets(lan.index, FIRST_HOST_OCTET + position))}/${LAN_PREFIX}`;
      planned.gateway = lan.gateway;
    }
    return planned;
  });

  const routerIds = topology.nodes.filter((node) => isRouter(node.id)).map((node) => node.id);
  const nats = new Set(topology.nodes.filter((node) => node.type === "nat").map((node) => node.id));
  const uplinks = [...nats].map((natId, index): PlannedUplink => ({
    natId,
    hostInterface: `mnweb-nat${index + 1}`,
    subnet: `${ip(p2pOctets(index, 0, UPLINK_THIRD_OCTET))}/${P2P_PREFIX}`,
    hostAddress: ip(p2pOctets(index, 1, UPLINK_THIRD_OCTET)),
    natAddress: ip(p2pOctets(index, 2, UPLINK_THIRD_OCTET)),
  }));
  return { networks, nodes, interfaces, routes: planRoutes(routerIds, nats, networks, interfaces), uplinks, warnings };
}

/** Rotas estáticas: próximo salto do menor caminho no grafo de roteadores. */
function planRoutes(routers: string[], nats: Set<string>, networks: PlannedNetwork[], interfaces: PlannedInterface[]): PlannedRoute[] {
  // Endereço (sem prefixo) de cada roteador em cada rede.
  const addressOf = new Map<string, string>();
  for (const item of interfaces) {
    if (item.address) addressOf.set(`${item.nodeId}|${item.networkId}`, item.address.split("/")[0]!);
  }

  // Vizinhos: roteadores que compartilham uma rede e têm endereço nela.
  const neighbors = new Map<string, { router: string; via: string }[]>(routers.map((router) => [router, []]));
  for (const network of networks) {
    for (const a of network.routers) {
      if (!addressOf.has(`${a}|${network.id}`)) continue;
      for (const b of network.routers) {
        const via = addressOf.get(`${b}|${network.id}`);
        if (a !== b && via) neighbors.get(a)!.push({ router: b, via });
      }
    }
  }

  const routes: PlannedRoute[] = [];
  for (const origin of routers) {
    // BFS a partir do roteador; guarda o primeiro salto usado para chegar a cada um.
    const firstHop = new Map<string, string | null>([[origin, null]]);
    const queue = [origin];
    while (queue.length) {
      const current = queue.shift()!;
      for (const next of neighbors.get(current)!) {
        if (firstHop.has(next.router)) continue;
        firstHop.set(next.router, current === origin ? next.via : firstHop.get(current)!);
        queue.push(next.router);
      }
    }
    const order = [...firstHop.keys()];

    for (const network of networks) {
      if (network.routers.includes(origin) && addressOf.has(`${origin}|${network.id}`)) continue;
      // O roteador alcançável mais próximo que está ligado a essa rede.
      const exit = order.find((router) => router !== origin && network.routers.includes(router));
      const via = exit ? firstHop.get(exit) : null;
      if (via) routes.push({ routerId: origin, destination: network.subnet, via });
    }

    // Rota padrão (internet) pelo NAT mais próximo. O NAT usa a própria saída para a máquina.
    const nat = nats.has(origin) ? undefined : order.find((router) => nats.has(router));
    const via = nat ? firstHop.get(nat) : null;
    if (via) routes.push({ routerId: origin, destination: "default", via });
  }
  return routes;
}
