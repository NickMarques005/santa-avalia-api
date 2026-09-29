import { Router } from "express";
import { sessionController } from "../../controllers/session.controller";
import { isAuthenticatedMiddleware } from "@middlewares/authenticateUser.middleware";
import { requireActiveAccountMiddleware } from "@middlewares/requireActiveAccount.middleware";
import { identifyCurrentUserSessionMiddleware } from "@middlewares/identifyCurrentUserSession.middleware";

const router = Router();

// Aplica autenticação
router.use(isAuthenticatedMiddleware);
router.use(requireActiveAccountMiddleware);
router.use(identifyCurrentUserSessionMiddleware);

// GET /sessions - Lista todas as sessões do usuário
router.get("/", sessionController.getAll);

// DELETE /sessions/:sessionId - Revoga uma sessão específica
router.delete("/:sessionId", sessionController.revokeOne);

// DELETE /sessions - Revoga todas as sessões exceto a atual
router.delete("/", sessionController.revokeAllExceptCurrent);

export default router;
