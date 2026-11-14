import { Router } from "express";
import multer from "multer";
import { MAX_ATTACHMENT_BYTES } from "../utils/attachments/evaluationAttachment.helper";
import { evaluationController } from "../controllers/evaluation.controller";
import { evaluationOverviewController } from "../controllers/evaluationOverview.controller";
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

// Anexos de respostas (arquivos de terceiros): memória, 1 arquivo por requisição, teto do servidor; o resto é validado no service.
const attachmentUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_ATTACHMENT_BYTES, files: 1 } });

evaluationRouter.use(isAuthenticatedMiddleware);
evaluationRouter.use(requireActiveAccountMiddleware);
evaluationRouter.use(apiRateLimitMiddleware);

// Rotas estáticas — precisam vir antes de "/:id"
evaluationRouter.get("/mine", evaluationController.listMine);
evaluationRouter.get("/mine/section", evaluationController.getMySection);
evaluationRouter.get("/overview-summary", evaluationController.getOverviewSummary);
// Visão geral agregada dos eventos do usuário (banner, KPIs e gráfico do "Visão geral")
evaluationRouter.get("/overview/banner", evaluationOverviewController.getBanner);
evaluationRouter.get("/overview/stats", evaluationOverviewController.getStats);
evaluationRouter.get("/overview/chart", evaluationOverviewController.getChart);

evaluationRouter.get("/:id", evaluationController.getEvaluationById);
evaluationRouter.get("/:id/detail", evaluationController.getEvaluationDetail);
evaluationRouter.patch("/:id", evaluationController.updateEvaluationAnswers);
evaluationRouter.get("/:id/form-videos/:videoFile/url", evaluationController.getFormVideoUrl);
evaluationRouter.post("/:id/attachments", attachmentUpload.single("file"), evaluationController.uploadAttachment);
evaluationRouter.get("/:id/attachments/:attachmentId/url", evaluationController.getAttachmentUrl);
evaluationRouter.delete("/:id/attachments/:attachmentId", evaluationController.deleteAttachment);
evaluationRouter.patch("/:id/submit", evaluationController.submitEvaluation);
evaluationRouter.patch("/:id/no-show", evaluationController.markNoShow);
evaluationRouter.patch("/:id/no-show/undo", evaluationController.undoNoShow);
evaluationRouter.patch("/:id/lock", evaluationController.lockEvaluation);
evaluationRouter.patch("/:id/unlock", evaluationController.unlockEvaluation);
evaluationRouter.patch("/:id/discard", evaluationController.discardEvaluation);
evaluationRouter.patch("/:id/restore-discarded", evaluationController.restoreDiscardedEvaluation);
evaluationRouter.patch("/:id/public-feedback", evaluationController.setPublicFeedbackHidden);

export default evaluationRouter;
