import { passwordController } from "@domains/users/controllers/password.controller";
import { Router } from "express";

const router = Router();

// PATCH Mudar senha do usuário /api/settings/password
router.patch("/", passwordController.updatePassword);

export default router;