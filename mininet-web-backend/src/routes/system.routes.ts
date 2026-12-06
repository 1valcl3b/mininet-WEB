import { Router } from "express";

import SystemController from "@/controllers/system.controller.ts";

const router = Router();

// Públicas: o editor carrega a paleta de componentes antes do login.
router.get("/health", SystemController.health);
router.get("/components", SystemController.readComponents);

export default router;
