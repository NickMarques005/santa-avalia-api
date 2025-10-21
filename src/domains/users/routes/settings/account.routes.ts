import { Router } from "express";
import { accountController } from "../../controllers/account.controller";
/**
 * Rotas dedicadas para configurações!
 */
const router = Router();

// PATCH Atualizar nome de usuário
router.patch("/username", accountController.updateUsername);

// DELETE Deletar conta do usuário
router.delete("/", accountController.delete);

export default router;