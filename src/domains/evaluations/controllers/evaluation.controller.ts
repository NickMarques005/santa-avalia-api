import { Request, Response } from "express";
import { asyncHandler } from "@utils/handlers/async/asyncHandler";
import { handleSuccess } from "@utils/handlers/response/responseHandler";
import { EvaluationContextType, EvaluationStatus } from "@app-types/models/evaluation.model.types";
import { getEvaluationDetailService } from "../services/evaluationDetail.service";
import { parseEvaluationStatuses } from "../utils/parseEvaluationStatuses.helper";
import {
    DiscardEvaluationDto,
    OpenRoundDto,
    SubmitEvaluationDto,
    UpdateEvaluationAnswersDto,
} from "../dtos/evaluation.dto";
import {
    discardEvaluationService,
    getEvaluationByIdService,
    getEvaluationsOverviewSummaryService,
    listEventEvaluationsForManagementService,
    listMyEvaluationsService,
    lockEvaluationService,
    markNoShowService,
    openRoundService,
    listRoundsService,
    restoreDiscardedEvaluationService,
    submitEvaluationService,
    unlockEvaluationService,
    updateEvaluationAnswersService,
} from "../services/evaluation.service";

const parsePageLimit = (req: Request) => {
    const page = Math.max(1, Number(req.query.page ?? 1) || 1);
    const limit = req.query.limit ? Math.min(100, Math.max(1, Number(req.query.limit) || 20)) : 20;
    return { page, limit };
};

/**
 * Mounted em /evaluations (flat — RDN Tarefa 4, mesma decisão de
 * arquitetura do domínio `tasks`: Evaluation é cross-evento pro próprio
 * avaliador ("Minhas Avaliações"/"visão geral") e cross-contexto (evento
 * hoje, apresentação na Fase C). Permissão de evento é checada dentro do
 * service, não por loadEvent/requireEventPermission — não há `:eventId` na
 * rota.
 */
export const evaluationController = {
    listMine: asyncHandler(async (req: Request, res: Response) => {
        const { page, limit } = parsePageLimit(req);
        const result = await listMyEvaluationsService({
            requesterUid: req.user!.uid,
            eventId: typeof req.query.eventId === "string" ? req.query.eventId : undefined,
            presentationId: typeof req.query.presentationId === "string" ? req.query.presentationId : undefined,
            projectId: typeof req.query.projectId === "string" ? req.query.projectId : undefined,
            formAssignmentId: typeof req.query.formAssignmentId === "string" ? req.query.formAssignmentId : undefined,
            contextType:
                typeof req.query.contextType === "string" ? (req.query.contextType as EvaluationContextType) : undefined,
            status: typeof req.query.status === "string" ? (req.query.status as EvaluationStatus) : undefined,
            statuses: parseEvaluationStatuses(req.query.statuses),
            round: req.query.round ? Number(req.query.round) : undefined,
            page,
            limit,
        });
        const { items, ...meta } = result;
        return handleSuccess({ res, data: items, meta, type: "evaluation" });
    }),

    getOverviewSummary: asyncHandler(async (req: Request, res: Response) => {
        const result = await getEvaluationsOverviewSummaryService(req.user!.uid);
        return handleSuccess({ res, data: result, type: "evaluation-overview" });
    }),

    getEvaluationById: asyncHandler(async (req: Request, res: Response) => {
        const result = await getEvaluationByIdService(req.params.id, req.user!.uid);
        return handleSuccess({ res, data: result, type: "evaluation" });
    }),

    getEvaluationDetail: asyncHandler(async (req: Request, res: Response) => {
        const result = await getEvaluationDetailService(req.params.id, req.user!.uid);
        return handleSuccess({ res, data: result, type: "evaluation-detail" });
    }),

    updateEvaluationAnswers: asyncHandler(async (req: Request, res: Response) => {
        const dto = UpdateEvaluationAnswersDto.parse(req.body);
        const result = await updateEvaluationAnswersService(req.params.id, req.user!.uid, dto);
        return handleSuccess({ res, message: "Respostas salvas", data: result, type: "evaluation" });
    }),

    submitEvaluation: asyncHandler(async (req: Request, res: Response) => {
        const dto = SubmitEvaluationDto.parse(req.body);
        const result = await submitEvaluationService(req.params.id, req.user!.uid, dto);
        return handleSuccess({ res, message: "Avaliação enviada", data: result, type: "evaluation" });
    }),

    markNoShow: asyncHandler(async (req: Request, res: Response) => {
        const result = await markNoShowService(req.params.id, req.user!.uid);
        return handleSuccess({ res, message: "Avaliador marcado como ausente", data: result, type: "evaluation" });
    }),

    lockEvaluation: asyncHandler(async (req: Request, res: Response) => {
        const result = await lockEvaluationService(req.params.id, req.user!.uid);
        return handleSuccess({ res, message: "Avaliação bloqueada", data: result, type: "evaluation" });
    }),

    unlockEvaluation: asyncHandler(async (req: Request, res: Response) => {
        const result = await unlockEvaluationService(req.params.id, req.user!.uid);
        return handleSuccess({ res, message: "Avaliação desbloqueada", data: result, type: "evaluation" });
    }),

    discardEvaluation: asyncHandler(async (req: Request, res: Response) => {
        const dto = DiscardEvaluationDto.parse(req.body);
        const result = await discardEvaluationService(req.params.id, req.user!.uid, dto);
        return handleSuccess({ res, message: "Avaliação descartada da consolidação", data: result, type: "evaluation" });
    }),

    restoreDiscardedEvaluation: asyncHandler(async (req: Request, res: Response) => {
        const result = await restoreDiscardedEvaluationService(req.params.id, req.user!.uid);
        return handleSuccess({ res, message: "Avaliação restaurada na consolidação", data: result, type: "evaluation" });
    }),
};

/**
 * Mounted em /events/:eventId/evaluations — só a visão de GESTÃO (todas as
 * evaluations de 1 evento, pra quem tem canManageEvaluations/organizador).
 * Ações individuais (get/autosave/submit/lock/unlock/no-show) vivem em
 * /evaluations (flat, `evaluationController` acima).
 */
export const evaluationEventController = {
    listForManagement: asyncHandler(async (req: Request, res: Response) => {
        const eventId = req.params.eventId;
        const { page, limit } = parsePageLimit(req);
        const result = await listEventEvaluationsForManagementService({
            eventId,
            evaluatorId: typeof req.query.evaluatorId === "string" ? req.query.evaluatorId : undefined,
            projectId: typeof req.query.projectId === "string" ? req.query.projectId : undefined,
            formAssignmentId: typeof req.query.formAssignmentId === "string" ? req.query.formAssignmentId : undefined,
            status: typeof req.query.status === "string" ? (req.query.status as EvaluationStatus) : undefined,
            round: req.query.round ? Number(req.query.round) : undefined,
            page,
            limit,
        });
        const { items, ...meta } = result;
        return handleSuccess({ res, data: items, meta, type: "evaluation" });
    }),
};

/** Mounted em /events/:eventId/projects/:projectId/form-assignments/:formAssignmentId/rounds. */
export const evaluationRoundsController = {
    listRounds: asyncHandler(async (req: Request, res: Response) => {
        const { formAssignmentId } = req.params;
        const result = await listRoundsService(formAssignmentId);
        return handleSuccess({ res, data: result, type: "evaluation-round" });
    }),

    openRound: asyncHandler(async (req: Request, res: Response) => {
        const { eventId, projectId, formAssignmentId } = req.params;
        OpenRoundDto.parse(req.body ?? {});
        const result = await openRoundService(
            eventId,
            projectId,
            formAssignmentId,
            req.user!.uid,
            req.event?.settings?.evaluation,
        );
        return handleSuccess({ res, status: 201, message: "Novo round aberto", data: result, type: "evaluation" });
    }),
};
