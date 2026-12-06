import HttpError from "@/errors/HttpError.ts";
import type { AddressPlan } from "@/services/addressing.ts";
import { openAgentConnection, readAgentReply } from "@/lib/agentClient.ts";
import { getRunningNetwork, type RuntimeNode } from "@/services/topologyRuntime.ts";

/*
 * Pingall: cada dispositivo com IP (hosts, roteadores, NAT) pinga todos os outros, como o pingall do
 * Mininet. Switches não têm IP e ficam de fora. Resultado por dispositivo:
 *   "fail"    não alcançou ninguém, ou ninguém o alcançou (é ele o problema);
 *   "partial" deixou de alcançar algum dispositivo que os outros alcançam;
 *   "ok"      alcançou todos, sem contar os que ninguém alcança (assim um host caído não
 *             deixa a rede inteira amarela).
 */

const MAX_PINGS = 4000;

export interface PingTarget {
  id: string;
  name: string;
  address: string;
}

export interface DeviceResult {
  id: string;
  name: string;
  address: string;
  status: "ok" | "partial" | "fail";
  reached: number;
  total: number;
  /** Nomes dos dispositivos que ele não alcançou. */
  unreachable: string[];
}

/** Endereço de cada dispositivo: o do host, ou o primeiro endereço de interface de roteador/NAT. */
export function pingTargets(plan: AddressPlan, nodes: RuntimeNode[]): PingTarget[] {
  const interfaceAddress = new Map<string, string>();
  for (const item of plan.interfaces) {
    if (item.address && !interfaceAddress.has(item.nodeId)) interfaceAddress.set(item.nodeId, item.address);
  }
  const running = new Set(nodes.map((node) => node.id));
  return plan.nodes.flatMap((node) => {
    const address = node.address ?? interfaceAddress.get(node.id);
    return address && running.has(node.id) ? [{ id: node.id, name: node.name, address: address.split("/")[0]! }] : [];
  });
}

/** Resultado por dispositivo, a partir do resultado de cada par origem -> destino. */
export function summarizePings(
  targets: PingTarget[],
  pairs: { source: PingTarget; target: PingTarget }[],
  results: boolean[],
): { devices: DeviceResult[]; received: number } {
  const devices = new Map<string, DeviceResult>(targets.map((target) => [target.id, {
    ...target, status: "ok", reached: 0, total: targets.length - 1, unreachable: [],
  }]));
  const reachedBy = new Map(targets.map((target) => [target.id, 0]));
  let received = 0;
  pairs.forEach(({ source, target }, index) => {
    if (results[index]) {
      devices.get(source.id)!.reached += 1;
      reachedBy.set(target.id, reachedBy.get(target.id)! + 1);
      received += 1;
    } else {
      devices.get(source.id)!.unreachable.push(target.name);
    }
  });

  const unreachableByAll = new Set(targets.filter((target) => reachedBy.get(target.id) === 0).map((target) => target.name));
  for (const device of devices.values()) {
    if (device.reached === 0 || unreachableByAll.has(device.name)) device.status = "fail";
    else if (device.unreachable.some((name) => !unreachableByAll.has(name))) device.status = "partial";
  }
  return { devices: [...devices.values()], received };
}

export async function pingAll(userId: string) {
  const { nodes, plan } = getRunningNetwork(userId);
  const pidOf = new Map(nodes.map((node) => [node.id, node.pid]));
  const targets = pingTargets(plan, nodes);
  if (targets.length < 2) {
    throw new HttpError("O Pingall precisa de pelo menos dois dispositivos com IP (hosts, roteadores ou NAT).", 400);
  }

  const pairs = targets.flatMap((source) => targets.filter((target) => target !== source).map((target) => ({ source, target })));
  if (pairs.length > MAX_PINGS) {
    throw new HttpError(`Dispositivos demais para o Pingall (${pairs.length} pings; o limite é ${MAX_PINGS}).`, 400);
  }

  const started = Date.now();
  const connection = await openAgentConnection({
    type: "pingall",
    pings: pairs.map(({ source, target }) => ({ pid: pidOf.get(source.id), address: target.address })),
  });
  let reply: Record<string, unknown>;
  try {
    ({ reply } = await readAgentReply(connection, 120_000));
  } catch (error) {
    if (error instanceof HttpError && error.code === 502) {
      throw new HttpError("O agente root não respondeu ao Pingall. Se ele é de antes desta versão, reinicie o 'npm run dev'.", 502);
    }
    throw error;
  } finally {
    connection.destroy();
  }
  const results = reply.results;
  if (reply.ok !== true || !Array.isArray(results) || results.length !== pairs.length) {
    throw new HttpError(typeof reply.message === "string" ? reply.message : "Resposta inválida do agente root.", 502);
  }

  const { devices, received } = summarizePings(targets, pairs, results.map((result) => result === true));
  return {
    devices,
    sent: pairs.length,
    received,
    dropPercent: Math.round(((pairs.length - received) / pairs.length) * 100),
    durationMs: Date.now() - started,
  };
}
