import { Router } from "express";

import ProjectController from "@/controllers/projects.controller.ts";
import { isAuthenticated } from "@/middlewares/isAuthenticated.ts";
import { requireJsonContentType as requireJson } from "@/middlewares/requireJsonContentType.ts";
import { validate } from "@/middlewares/validate.ts";
import {
  createProjectSchema,
  removeProjectSchema,
  showProjectSchema,
  updateProjectSchema,
} from "@/schemas/project.schema.ts";

const router = Router();

// Nenhuma rota de projetos é pública.
router.post("/projects", isAuthenticated, requireJson, validate(createProjectSchema), ProjectController.create);
router.get("/projects", isAuthenticated, ProjectController.read);
router.get("/projects/:id", isAuthenticated, validate(showProjectSchema), ProjectController.readById);
router.put("/projects/:id", isAuthenticated, requireJson, validate(updateProjectSchema), ProjectController.update);
router.delete("/projects/:id", isAuthenticated, validate(removeProjectSchema), ProjectController.remove);
router.get("/projects/:id/history", isAuthenticated, validate(showProjectSchema), ProjectController.readHistory);

export default router;
