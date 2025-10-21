import { Router } from "express";
import { profileController } from "../../controllers/profile.controller";
/**
 * Rotas dedicadas para configurações!
 */
const router = Router();

// Atualizar dados de perfil
router.put("/", profileController.updateProfile);

// Remover avatar do usuário
router.delete("/avatar", profileController.deleteProfilePicture);

export default router;