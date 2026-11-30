import { Router } from "express";
import { evaluationEventController } from "../controllers/evaluation.controller";
import { loadEvent } from "@middlewares/loadEvent.middleware";
import { requireEventPermission } from "@middlewares/requireEventPermission.middleware";
import { requireEventMember } from "@middlewares/requireEventMember.middleware";

/**
 * Mounted em /events/:eventId/evaluations — só a visão de GESTÃO (listagem
 * de TODAS as evaluations de 1 evento, pra quem tem canManageEvaluations ou
 * é organizador). Ações individuais (get/autosave/submit/lock/unlock/
 * no-show) vivem em /evaluations (flat) — ver evaluation.routes.ts.
 */
const evaluationEventRouter = Router({ mergeParams: true });

evaluationEventRouter.get(
    "/",
    loadEvent,
    requireEventPermission("canManageEvaluations"),
    evaluationEventController.listForManagement,
);

evaluationEventRouter.patch(
    "/projects/:projectId/no-show",
    loadEvent,
    requireEventPermission("canManageEvaluations"),
    evaluationEventController.markProjectNoShow,
);

// Cronômetro da avaliação: o service decide quem pode (avaliador inicia/pausa; gestão zera).
evaluationEventRouter.patch("/:evaluationId/timer", loadEvent, requireEventMember, evaluationEventController.controlTimer);

export default evaluationEventRouter;
