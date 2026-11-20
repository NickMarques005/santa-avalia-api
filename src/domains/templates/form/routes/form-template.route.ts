import express from "express";
import { isAuthenticatedMiddleware } from "@middlewares/authenticateUser.middleware";
import { requireActiveAccountMiddleware } from "@middlewares/requireActiveAccount.middleware";
import { apiRateLimitMiddleware } from "@middlewares/rateLimit.middleware";
import { formTemplateController } from "../controllers/form-template.controller";

const formTemplateRouter = express.Router();

formTemplateRouter.use(apiRateLimitMiddleware);
formTemplateRouter.use(isAuthenticatedMiddleware);
formTemplateRouter.use(requireActiveAccountMiddleware);

formTemplateRouter.post("/", formTemplateController.createTemplate);
formTemplateRouter.get("/", formTemplateController.listTemplates);
// antes de /:id, senão "import-items" vira um id
formTemplateRouter.get("/import-items", formTemplateController.retrieveTemplateItemsForImport);
formTemplateRouter.get("/:id", formTemplateController.getTemplateById);
formTemplateRouter.patch("/:id", formTemplateController.updateTemplate);

// visibilidade: personal→shared (dono ou admin) / qualquer→global (admin only) — enforcement no service
formTemplateRouter.patch("/:id/visibility", formTemplateController.setVisibility);

// arquivamento de template
formTemplateRouter.post("/:id/archive", formTemplateController.archiveTemplate);
formTemplateRouter.post("/:id/unarchive", formTemplateController.unarchiveTemplate);

// incrementa uso (ex.: quando alguém aplica o template a um formulário)
formTemplateRouter.post("/:id/increment-usage", formTemplateController.incrementUsage);

// duplica o template (sempre nasce personal do ator que duplicou)
formTemplateRouter.post("/:id/duplicate", formTemplateController.duplicateTemplate);

formTemplateRouter.delete("/:id", formTemplateController.deleteTemplate);

// ações em lote (seleção múltipla no toolbar de Templates) — body { ids: string[] }
formTemplateRouter.post("/bulk-archive", formTemplateController.bulkArchiveTemplates);
formTemplateRouter.delete("/", formTemplateController.bulkDeleteTemplates);

export default formTemplateRouter;
