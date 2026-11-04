import { Router } from "express";
import { apiRateLimitMiddleware } from "@middlewares/rateLimit.middleware";
import { isAuthenticatedMiddleware } from "@middlewares/authenticateUser.middleware";
import { requireActiveAccountMiddleware } from "@middlewares/requireActiveAccount.middleware";
import { googleFormsIntegrationController } from "@domains/integrations/controllers/googleFormsIntegration.controller";

/**
 * Proxy de leitura pra integrações de terceiro (hoje só Google Forms — Fase 1
 * de importação). Mantido fora de `forms/` de propósito: não é dono de
 * persistência nenhuma, só busca + mapeia dado externo.
 */
const router = Router();

router.use(isAuthenticatedMiddleware);
router.use(requireActiveAccountMiddleware);
router.use(apiRateLimitMiddleware);

router.get("/:formId", googleFormsIntegrationController.retrieveGoogleFormById);
router.post("/import", googleFormsIntegrationController.importFormsAsDrafts);
router.post("/export",googleFormsIntegrationController.exportFormsToGoogle);
router.post("/export-templates", googleFormsIntegrationController.exportFormTemplatesToGoogle);

export default router;
