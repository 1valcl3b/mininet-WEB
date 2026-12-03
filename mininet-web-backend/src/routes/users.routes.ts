import { Router } from "express";

import UsersController from "../controllers/users.controller.js";
import { isAuthenticated } from "../middlewares/isAuthenticated.js";
import { validate } from "../middlewares/validate.js";
import { createUserSchema } from "../schemas/auth.schema.js";

const router = Router();

router.post("/", validate(createUserSchema), UsersController.create);
router.get("/me", isAuthenticated, UsersController.me);

export default router;