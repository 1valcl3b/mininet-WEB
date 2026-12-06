import type { Request, Response } from "express";

import { planAddressing } from "../services/addressing.js";
import { generateTopologyScript, validateTopology } from "../services/topology.js";

/**
 * Plano de endereçamento e topo.py de uma topologia, sem salvar nada.
 * O editor usa para colorir as redes, mostrar IPs e preencher o painel Python / Export.
 */
export function plan(req: Request, res: Response) {
  const topology = validateTopology(req.body);
  const addressing = planAddressing(topology);
  res.json({ plan: addressing, python: generateTopologyScript(topology, addressing) });
}
