import type { Request, Response } from "express";

import { validated } from "@/middlewares/validate.ts";
import { planTopologySchema } from "@/schemas/topology.schema.ts";
import { planAddressing } from "@/services/addressing.ts";
import { generateTopologyScript, validateTopology } from "@/services/topology.ts";

/**
 * Plano de endereçamento e topo.py de uma topologia, sem salvar nada.
 * O editor usa para colorir as redes, mostrar IPs e preencher o painel Python / Export.
 */
async function plan(req: Request, res: Response) {
  const { body } = validated(req, planTopologySchema);

  // Os limites de tamanho (1 a 200 nós) ficam em validateTopology, compartilhado com o Start.
  const topology = validateTopology(body);
  const addressing = planAddressing(topology);

  return res.json({ plan: addressing, python: generateTopologyScript(topology, addressing) });
}

export default { plan };
