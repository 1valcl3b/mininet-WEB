import { Router } from "express";

import ProjectsController from "../controllers/projects.controller.js";
import RuntimeController from "../controllers/runtime.controller.js";
import { isAuthenticated } from "../middlewares/isAuthenticated.js";
import { validate } from "../middlewares/validate.js";
import { createProjectSchema, projectIdSchema, updateProjectSchema } from "../schemas/project.schema.js";

const router = Router();

router.use(isAuthenticated);
router.get("/", ProjectsController.list);
router.post("/", validate(createProjectSchema), ProjectsController.create);
router.get("/:id/history", validate(projectIdSchema, "params"), ProjectsController.history);
router.post("/:id/start", validate(projectIdSchema, "params"), RuntimeController.start);
router.post("/:id/stop", validate(projectIdSchema, "params"), RuntimeController.stop);
router.get("/:id", validate(projectIdSchema, "params"), ProjectsController.read);
router.put("/:id", validate(projectIdSchema, "params"), validate(updateProjectSchema), ProjectsController.update);
router.delete("/:id", validate(projectIdSchema, "params"), ProjectsController.remove);

export default router;