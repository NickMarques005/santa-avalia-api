import express from "express";
import { isAuthenticatedMiddleware } from "../../../../middlewares/authenticateUser.middleware";
import { templateDisciplineController } from "../controllers/template-discipline.controller";

const templateDisciplineRouter = express.Router();

/**
 * Rotas para gerenciar templates de disciplina
 */
templateDisciplineRouter.post("/", isAuthenticatedMiddleware, templateDisciplineController.createTemplate);
templateDisciplineRouter.get("/", templateDisciplineController.listTemplates);
templateDisciplineRouter.get("/:id", templateDisciplineController.getTemplateById);
templateDisciplineRouter.patch("/:id", isAuthenticatedMiddleware, templateDisciplineController.updateTemplate);

// incrementa uso (ex.: quando alguém aplica o template a uma disciplina/projeto)
templateDisciplineRouter.post("/:id/increment-usage", isAuthenticatedMiddleware, templateDisciplineController.incrementUsage);

// arquivamento de template
templateDisciplineRouter.post("/:id/archive", isAuthenticatedMiddleware, templateDisciplineController.archiveTemplate);
templateDisciplineRouter.post("/:id/unarchive", isAuthenticatedMiddleware, templateDisciplineController.unarchiveTemplate);

// remoção de template
templateDisciplineRouter.delete("/:id", isAuthenticatedMiddleware, templateDisciplineController.deleteTemplate);

export default templateDisciplineRouter;