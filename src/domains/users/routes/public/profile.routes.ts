import { Router } from "express";
import { profileController } from "../../controllers/profile.controller";

const profileRouter = Router();

// Buscar perfil público do usuário
profileRouter.get("/:username", profileController.getPublicProfile);

export default profileRouter;