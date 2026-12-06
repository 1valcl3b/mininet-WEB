import { Router } from "express";

import LogController from "@/controllers/logs.controller.ts";
import { isAuthenticated } from "@/middlewares/isAuthenticated.ts";
import { validate } from "@/middlewares/validate.ts";
import { readLogsSchema } from "@/schemas/log.schema.ts";

const router = Router();

router.get("/logs", isAuthenticated, validate(readLogsSchema), LogController.read);

export default router;
