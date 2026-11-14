import { Router } from "express";
import { isAuthenticatedMiddleware } from "@middlewares/authenticateUser.middleware";
import { requireActiveAccountMiddleware } from "@middlewares/requireActiveAccount.middleware";
import { checkRoleMiddleware } from "@middlewares/checkRole.middleware";
import { apiRateLimitMiddleware } from "@middlewares/rateLimit.middleware";
import { presentationController } from "../controllers/presentation.controller";
import presentationProjectRouter from "./presentation-project.routes";
import { presentationExternalInviteRouter } from "@domains/externalEvaluators/routes/externalInvite.routes";

const presentationRouter = Router();

presentationRouter.use(isAuthenticatedMiddleware);
presentationRouter.use(requireActiveAccountMiddleware);
presentationRouter.use(apiRateLimitMiddleware);

// Criação: apenas gerente ou administrador
presentationRouter.post(
  "/",
  checkRoleMiddleware(["gerente", "administrador"]),
  presentationController.createPresentation,
);

// Minhas apresentações (onde sou criador ou participante)
presentationRouter.get("/me", presentationController.listMyPresentations);
presentationRouter.get("/form-usage/:formId", presentationController.listFormUsage);

// Detalhe (acesso verificado no service)
presentationRouter.get("/:id", presentationController.getPresentation);

// Atualização (verificado no service — criador ou canManage)
presentationRouter.patch("/:id", presentationController.updatePresentation);

// Lifecycle
presentationRouter.patch("/:id/start", presentationController.startPresentation);
presentationRouter.patch("/:id/finish", presentationController.finishPresentation);
presentationRouter.patch("/:id/turn", presentationController.presentationTurn);

// Remoção (verificado no service — apenas criador ou administrador)
presentationRouter.delete("/:id", presentationController.deletePresentation);

// Participantes
presentationRouter.post("/:id/participants", presentationController.addParticipant);
presentationRouter.delete("/:id/participants/:userId", presentationController.removeParticipant);

// Avaliações (gestão vê todas; participante só as próprias)
presentationRouter.get("/:id/evaluations", presentationController.listEvaluations);

// Resultado (gestão: a qualquer momento; participante: depois de encerrada) e planilha
presentationRouter.get("/:id/results", presentationController.getResults);
presentationRouter.get("/:id/results/export", presentationController.exportResults);

// Disciplinas próprias (criar em lote, editar, remover) — "manage" checado no serviço
presentationRouter.post("/:id/disciplines/batch", presentationController.createDisciplines);
presentationRouter.patch("/:id/disciplines/:disciplineId", presentationController.updateDiscipline);
presentationRouter.delete("/:id/disciplines/:disciplineId", presentationController.deleteDiscipline);
presentationRouter.put("/:id/disciplines/:disciplineId/projects", presentationController.setDisciplineProjects);

// Atualizar as cópias de form desatualizadas (rascunho) — "manage" + dono da origem checados no serviço
presentationRouter.post("/:id/forms/sync", presentationController.syncForms);

// Convites de avaliador externo (magic link) — acesso "manage" checado no serviço
presentationRouter.use("/:id/external-invites", presentationExternalInviteRouter);

// Sub-rotas de projetos
presentationRouter.use("/:presentationId/projects", presentationProjectRouter);

export default presentationRouter;
