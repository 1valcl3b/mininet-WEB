import { Router } from "express";

import TopologyController from "@/controllers/topology.controller.ts";
import { requireJsonContentType as requireJson } from "@/middlewares/requireJsonContentType.ts";
import { validate } from "@/middlewares/validate.ts";
import { planTopologySchema } from "@/schemas/topology.schema.ts";

const router = Router();

// Pública: calcula o plano do diagrama em edição, sem salvar nada nem tocar no Mininet.
router.post("/topology/plan", requireJson, validate(planTopologySchema), TopologyController.plan);

export default router;
