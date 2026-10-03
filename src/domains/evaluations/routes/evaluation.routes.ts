import { Router } from "express";
import { evaluationController } from "../controllers/evaluation.controller";
import { isAuthenticatedMiddleware } from "@middlewares/authenticateUser.middleware";
import { requireActiveAccountMiddleware } from "@middlewares/requireActiveAccount.middleware";
import { apiRateLimitMiddleware } from "@middlewares/rateLimit.middleware";

/**
 * Rotas flat (`/evaluations/...`), NÃO aninhadas em `/events/:eventId/evaluations`
 * — mesma decisão de arquitetura do domínio `tasks` (ver `task.routes.ts`):
 * Evaluation é cross-evento pro próprio avaliador ("Minhas Avaliações"/
 * "visão geral") e cross-contexto (evento hoje, apresentação na Fase C).
 * Sem `loadEvent`/`requireEventPermission` aqui: toda checagem de
 * evento/permissão acontece na camada de service
 * (`assertCanManageEvaluation` em evaluation.service.ts), já que não há
 * `:eventId` de rota. A visão de GESTÃO de 1 evento inteiro continua
 * aninhada em `/events/:eventId/evaluations` (ver evaluationEvent.routes.ts).
 */
const evaluationRouter = Router();

evaluationRouter.use(isAuthenticatedMiddleware);
evaluationRouter.use(requireActiveAccountMiddleware);
evaluationRouter.use(apiRateLimitMiddleware);

// Rotas estáticas — precisam vir antes de "/:id"
evaluationRouter.get("/mine", evaluationController.listMine);
evaluationRouter.get("/overview-summary", evaluationController.getOverviewSummary);

evaluationRouter.get("/:id", evaluationController.getEvaluationById);
evaluationRouter.get("/:id/detail", evaluationController.getEvaluationDetail);
evaluationRouter.patch("/:id", evaluationController.updateEvaluationAnswers);
evaluationRouter.patch("/:id/submit", evaluationController.submitEvaluation);
evaluationRouter.patch("/:id/no-show", evaluationController.markNoShow);
evaluationRouter.patch("/:id/lock", evaluationController.lockEvaluation);
evaluationRouter.patch("/:id/unlock", evaluationController.unlockEvaluation);
evaluationRouter.patch("/:id/discard", evaluationController.discardEvaluation);
evaluationRouter.patch("/:id/restore-discarded", evaluationController.restoreDiscardedEvaluation);

export default evaluationRouter;
