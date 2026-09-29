import express from "express";
import { isAuthenticatedMiddleware } from "../../../../middlewares/authenticateUser.middleware";
import { requireActiveAccountMiddleware } from "../../../../middlewares/requireActiveAccount.middleware";
import { templateDisciplineController } from "../controllers/template-discipline.controller";
import { apiRateLimitMiddleware } from "../../../../middlewares/rateLimit.middleware";

const templateDisciplineRouter = express.Router();

templateDisciplineRouter.use(apiRateLimitMiddleware);
// Autenticação obrigatória em toda a rota — necessária pra filtrar
// visibilidade `personal` mesmo em GET (ver template-discipline.repository.ts).
templateDisciplineRouter.use(isAuthenticatedMiddleware);
templateDisciplineRouter.use(requireActiveAccountMiddleware);

/**
 * Rotas para gerenciar templates de disciplina
 */
templateDisciplineRouter.post("/", templateDisciplineController.createTemplate);
templateDisciplineRouter.get("/", templateDisciplineController.listTemplates);
templateDisciplineRouter.get("/:id", templateDisciplineController.getTemplateById);
templateDisciplineRouter.patch("/:id", templateDisciplineController.updateTemplate);

// visibilidade: personal→shared (dono ou admin) / qualquer→global (admin only) — enforcement no service
templateDisciplineRouter.patch("/:id/visibility", templateDisciplineController.setVisibility);

// duplica o template (sempre nasce personal de quem duplicou)
templateDisciplineRouter.post("/:id/duplicate", templateDisciplineController.duplicateTemplate);

// incrementa uso (ex.: quando alguém aplica o template a uma disciplina/projeto)
templateDisciplineRouter.post("/:id/increment-usage", templateDisciplineController.incrementUsage);

// arquivamento de template
templateDisciplineRouter.post("/:id/archive", templateDisciplineController.archiveTemplate);
templateDisciplineRouter.post("/:id/unarchive", templateDisciplineController.unarchiveTemplate);

// remoção de template
templateDisciplineRouter.delete("/:id", templateDisciplineController.deleteTemplate);

// ações em lote (seleção múltipla no toolbar de Templates) — body { ids: string[] }
templateDisciplineRouter.post("/bulk-archive", templateDisciplineController.bulkArchiveTemplates);
templateDisciplineRouter.delete("/", templateDisciplineController.bulkDeleteTemplates);

export default templateDisciplineRouter;
