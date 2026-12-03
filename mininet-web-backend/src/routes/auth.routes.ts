import { Router } from "express";

import AuthController from "../controllers/auth.controller.js";
import { validate } from "../middlewares/validate.js";
import { signinSchema } from "../schemas/auth.schema.js";

const router = Router();

router.post("/signin", validate(signinSchema), AuthController.signin);

export default router;