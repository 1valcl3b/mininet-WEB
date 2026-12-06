import { z } from "zod";

export const topologySchema = z.object({
  version: z.literal(1),
  nodes: z.array(z.object({
    id: z.string().min(1).max(64),
    type: z.enum(["host", "switch", "router", "controller", "nat"]),
    x: z.number().finite().min(0).max(100000),
    y: z.number().finite().min(0).max(100000),
  }).strict()).max(200),
  links: z.array(z.object({
    source: z.string().min(1).max(64),
    target: z.string().min(1).max(64),
  }).strict()).max(500),
}).strict().superRefine((topology, context) => {
  const ids = new Set<string>();
  const names = new Set<string>();
  for (const [index, node] of topology.nodes.entries()) {
    if (!/^[A-Za-z_][A-Za-z0-9_-]*$/.test(node.id)) {
      context.addIssue({ code: "custom", path: ["nodes", index, "id"], message: "Identificador de nó inválido." });
      continue;
    }
    const name = node.id.replace(/[^A-Za-z0-9_]/g, "_");
    if (ids.has(node.id) || names.has(name)) {
      context.addIssue({ code: "custom", path: ["nodes", index, "id"], message: "Identificador de nó duplicado." });
    }
    ids.add(node.id);
    names.add(name);
  }

  const pairs = new Set<string>();
  for (const [index, link] of topology.links.entries()) {
    if (!ids.has(link.source) || !ids.has(link.target) || link.source === link.target) {
      context.addIssue({ code: "custom", path: ["links", index], message: "O enlace referencia nós inválidos." });
      continue;
    }
    const pair = [link.source, link.target].sort().join("\0");
    if (pairs.has(pair)) {
      context.addIssue({ code: "custom", path: ["links", index], message: "Enlace duplicado." });
    }
    pairs.add(pair);
  }
});

export type Topology = z.infer<typeof topologySchema>;
/** Plano de endereçamento de uma topologia ainda não salva (o diagrama em edição). */
export const planTopologySchema = z.object({ body: topologySchema });
