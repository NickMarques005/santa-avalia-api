import { Request, Response } from "express";
import { asyncHandler } from "@utils/handlers/async/asyncHandler";
import { handleSuccess } from "@utils/handlers/response/responseHandler";
import { ForbiddenError } from "@utils/errors";
import { resolveUserObjectId } from "@utils/helpers/user/resolveUserObjectId.helper";
import { checkEventPermission } from "@domains/events/helpers/checkEventPermission.helper";
import { EvaluationsRepository } from "../repositories/evaluations.repository";
import { canEvaluatorViewResults, toEvaluatorProjectResult } from "../utils/evaluationVisibility.helper";
import {
    getConsolidatedResultService,
    getEventResultsService,
    getProjectResultService,
} from "../services/consolidation.service";

/** Consolidação (Fase 4b) — só leitura, só gestão (`canManageEvaluations` ou organizador, checado nas rotas). */
export const consolidationController = {
    /** `GET /events/:eventId/results` — ranking do evento. */
    getEventResults: asyncHandler(async (req: Request, res: Response) => {
        const result = await getEventResultsService(req.params.eventId);
        return handleSuccess({ res, data: result, type: "event-results" });
    }),

    /**
     * `GET /events/:eventId/projects/:projectId/result` — resultado de 1 projeto (nota, posição, formulários).
     * Gestão vê tudo. O avaliador só vê o resumo do projeto que ele avaliou, com o evento terminado e
     * `evaluation.resultsVisibleToEvaluators` ligado (sem pesos, descartes, outliers nem revisão).
     */
    getProjectResult: asyncHandler(async (req: Request, res: Response) => {
        const { eventId, projectId } = req.params;
        const event = req.event!;
        const uid = req.user!.uid;

        if (checkEventPermission(event, uid, "canManageEvaluations")) {
            const result = await getProjectResultService(eventId, projectId);
            return handleSuccess({ res, data: result, type: "project-result" });
        }

        const evaluatorId = await resolveUserObjectId(uid);
        const isMember = event.members?.some((member) => member.uid === uid) ?? false;
        const evaluated =
            isMember && evaluatorId ? await EvaluationsRepository.hasCompletedOnProject(eventId, projectId, String(evaluatorId)) : false;
        if (!canEvaluatorViewResults(event, evaluated)) {
            throw new ForbiddenError("Sem permissão para esta ação no evento.", "INSUFFICIENT_EVENT_PERMISSION");
        }
        const result = await getProjectResultService(eventId, projectId);
        return handleSuccess({ res, data: toEvaluatorProjectResult(result), type: "project-result" });
    }),

    /** `GET /events/:eventId/projects/:projectId/form-assignments/:formAssignmentId/consolidated`. */
    getConsolidated: asyncHandler(async (req: Request, res: Response) => {
        const { eventId, projectId, formAssignmentId } = req.params;
        const result = await getConsolidatedResultService(eventId, projectId, formAssignmentId);
        return handleSuccess({ res, data: result, type: "consolidated-result" });
    }),
};
