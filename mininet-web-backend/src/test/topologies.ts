/**
 * Topologias de exemplo para os testes de serviço (endereçamento, topo.py e pingall).
 * Não termina em `.test.ts`: o test runner não o executa como suíte.
 */
import { validateTopology } from "@/services/topology.ts";

type NodeType = "host" | "switch" | "router" | "controller" | "nat";

/** Monta uma topologia a partir de "a-b" e ids no formato tipo-N. */
export function topo(nodes: string[], links: string[]) {
  return validateTopology({
    version: 1,
    nodes: nodes.map((id) => ({ id, type: id.split("-")[0] as NodeType, x: 0, y: 0 })),
    links: links.map((pair) => {
      const [source, target] = pair.split(" ");
      return { source, target };
    }),
  });
}

export const simple = {
  version: 1,
  nodes: [
    { id: "host-1", type: "host", x: 30, y: 40 },
    { id: "switch-1", type: "switch", x: 180, y: 40 },
  ],
  links: [{ source: "host-1", target: "switch-1" }],
};
