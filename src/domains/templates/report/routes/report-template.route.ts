import express from "express";
import { isAuthenticatedMiddleware } from "@middlewares/authenticateUser.middleware";
import { requireActiveAccountMiddleware } from "@middlewares/requireActiveAccount.middleware";
import { apiRateLimitMiddleware } from "@middlewares/rateLimit.middleware";
import { reportTemplateController } from "../controllers/report-template.controller";

const reportTemplateRouter = express.Router();

reportTemplateRouter.use(apiRateLimitMiddleware);
reportTemplateRouter.use(isAuthenticatedMiddleware);
reportTemplateRouter.use(requireActiveAccountMiddleware);

reportTemplateRouter.post("/", reportTemplateController.createTemplate);
reportTemplateRouter.get("/", reportTemplateController.listTemplates);

// ações em lote (seleção múltipla no toolbar de Templates) — body { ids: string[] }
reportTemplateRouter.post("/bulk-archive", reportTemplateController.bulkArchiveTemplates);
reportTemplateRouter.delete("/", reportTemplateController.bulkDeleteTemplates);

reportTemplateRouter.get("/:id", reportTemplateController.getTemplateById);
reportTemplateRouter.patch("/:id", reportTemplateController.updateTemplate);

// visibilidade: personal→shared (dono ou admin) / qualquer→global (admin only) — enforcement no service
reportTemplateRouter.patch("/:id/visibility", reportTemplateController.setVisibility);

reportTemplateRouter.post("/:id/archive", reportTemplateController.archiveTemplate);
reportTemplateRouter.post("/:id/unarchive", reportTemplateController.unarchiveTemplate);

// incrementa uso manualmente (a geração a partir do template já conta sozinha via `templateId` do generate)
reportTemplateRouter.post("/:id/increment-usage", reportTemplateController.incrementUsage);

// duplica o template (sempre nasce personal do ator que duplicou)
reportTemplateRouter.post("/:id/duplicate", reportTemplateController.duplicateTemplate);

reportTemplateRouter.delete("/:id", reportTemplateController.deleteTemplate);

export default reportTemplateRouter;
