import { Router } from "express";

import LogsController, { logsQuerySchema } from "../controllers/logs.controller.js";
import { isAuthenticated } from "../middlewares/isAuthenticated.js";
import { validate } from "../middlewares/validate.js";

const router = Router();

router.get("/", isAuthenticated, validate(logsQuerySchema, "query"), LogsController.list);

export default router;