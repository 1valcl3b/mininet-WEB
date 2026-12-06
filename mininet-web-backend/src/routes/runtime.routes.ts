import { Router } from "express";

import RuntimeController from "@/controllers/runtime.controller.ts";
import { isAuthenticated } from "@/middlewares/isAuthenticated.ts";
import { requireJsonContentType as requireJson } from "@/middlewares/requireJsonContentType.ts";
import { validate } from "@/middlewares/validate.ts";
import { showProjectSchema } from "@/schemas/project.schema.ts";
import { createTerminalSchema } from "@/schemas/runtime.schema.ts";

const router = Router();

// Executar a rede no Mininet: start/stop do projeto salvo e o que só existe com a rede no ar.
router.post("/projects/:id/start", isAuthenticated, validate(showProjectSchema), RuntimeController.start);
router.post("/projects/:id/stop", isAuthenticated, validate(showProjectSchema), RuntimeController.stop);
router.get("/runtime/status", isAuthenticated, RuntimeController.status);
router.post("/runtime/terminals", isAuthenticated, requireJson, validate(createTerminalSchema), RuntimeController.createTerminal);
router.post("/runtime/pingall", isAuthenticated, RuntimeController.pingall);

export default router;
