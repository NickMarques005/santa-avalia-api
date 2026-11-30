import { Request, Response } from "express";
import { asyncHandler } from "@utils/handlers/async/asyncHandler";
import { handleSuccess } from "@utils/handlers/response/responseHandler";
import { EvaluationContextType, EvaluationStatus } from "@app-types/models/evaluation.model.types";
import { BadRequestError } from "@utils/errors";
import {
    deleteEvaluationAttachmentService,
    getEvaluationAttachmentUrlService,
    uploadEvaluationAttachmentService,
} from "../services/evaluationAttachment.service";
import { getEvaluationFormVideoUrlService } from "../services/evaluationFormVideo.service";
import { getEvaluationDetailService } from "../services/evaluationDetail.service";
import { controlEventEvaluationTimerService } from "../services/eventEvaluationTimer.service";
import { z } from "zod";

const EvaluationTimerDto = z.object({ action: z.enum(["start", "pause", "reset"]) });
import { getMyEvaluationsSectionService } from "../services/myEvaluationsSection.service";
import {
    claimEvaluationService,
    listOpenAssignmentsService,
    releaseClaimService,
    setOpenAssignmentsClosedService,
} from "../services/openAssignment.service";
import { openAssignmentClosureSchema } from "../dtos/openAssignment.dto";
import { parseEvaluationStatuses } from "../utils/parseEvaluationStatuses.helper";
import {
    DiscardEvaluationDto,
    PublicFeedbackVisibilityDto,
    SubmitEvaluationDto,
    UnlockEvaluationDto,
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
    markProjectNoShowService,
    undoNoShowService,
    restoreDiscardedEvaluationService,
    setPublicFeedbackHiddenService,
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
            search: typeof req.query.search === "string" ? req.query.search : undefined,
            eventId: typeof req.query.eventId === "string" ? req.query.eventId : undefined,
            presentationId: typeof req.query.presentationId === "string" ? req.query.presentationId : undefined,
            projectId: typeof req.query.projectId === "string" ? req.query.projectId : undefined,
            formAssignmentId: typeof req.query.formAssignmentId === "string" ? req.query.formAssignmentId : undefined,
            contextType:
                typeof req.query.contextType === "string" ? (req.query.contextType as EvaluationContextType) : undefined,
            status: typeof req.query.status === "string" ? (req.query.status as EvaluationStatus) : undefined,
            statuses: parseEvaluationStatuses(req.query.statuses),
            page,
            limit,
        });
        const { items, ...meta } = result;
        return handleSuccess({ res, data: items, meta, type: "evaluation" });
    }),

    getMySection: asyncHandler(async (req: Request, res: Response) => {
        const result = await getMyEvaluationsSectionService(req.user!.uid);
        return handleSuccess({ res, data: result, type: "evaluation-section" });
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

    uploadAttachment: asyncHandler(async (req: Request, res: Response) => {
        const questionId = typeof req.body?.questionId === "string" ? req.body.questionId : "";
        if (!req.file) throw new BadRequestError("Nenhum arquivo enviado.");
        if (!questionId) throw new BadRequestError("questionId é obrigatório.");
        const result = await uploadEvaluationAttachmentService(req.params.id, req.user!.uid, { questionId, file: req.file });
        return handleSuccess({ res, status: 201, message: "Arquivo enviado", data: result });
    }),

    deleteAttachment: asyncHandler(async (req: Request, res: Response) => {
        await deleteEvaluationAttachmentService(req.params.id, req.user!.uid, req.params.attachmentId);
        return handleSuccess({ res, message: "Arquivo removido" });
    }),

    getAttachmentUrl: asyncHandler(async (req: Request, res: Response) => {
        const result = await getEvaluationAttachmentUrlService(
            req.params.id,
            req.user!.uid,
            req.params.attachmentId,
            req.query.inline === "1",
        );
        return handleSuccess({ res, data: result });
    }),

    getFormVideoUrl: asyncHandler(async (req: Request, res: Response) => {
        const result = await getEvaluationFormVideoUrlService(req.params.id, req.user!.uid, req.params.videoFile);
        return handleSuccess({ res, data: result });
    }),

    undoNoShow: asyncHandler(async (req: Request, res: Response) => {
        const result = await undoNoShowService(req.params.id, req.user!.uid);
        return handleSuccess({ res, message: "A avaliação voltou a ficar disponível", data: result, type: "evaluation" });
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
        const dto = UnlockEvaluationDto.parse(req.body);
        const result = await unlockEvaluationService(req.params.id, req.user!.uid, dto);
        return handleSuccess({ res, message: "Avaliação desbloqueada", data: result, type: "evaluation" });
    }),

    discardEvaluation: asyncHandler(async (req: Request, res: Response) => {
        const dto = DiscardEvaluationDto.parse(req.body);
        const result = await discardEvaluationService(req.params.id, req.user!.uid, dto);
        return handleSuccess({ res, message: "Avaliação descartada da consolidação", data: result, type: "evaluation" });
    }),

    setPublicFeedbackHidden: asyncHandler(async (req: Request, res: Response) => {
        const { hidden } = PublicFeedbackVisibilityDto.parse(req.body);
        const result = await setPublicFeedbackHiddenService(req.params.id, req.user!.uid, hidden);
        return handleSuccess({
            res,
            message: hidden ? "Comentário escondido da página pública" : "Comentário visível na página pública",
            data: result,
            type: "evaluation",
        });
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
    /** PATCH /events/:eventId/evaluations/projects/:projectId/no-show — "grupo não compareceu" no projeto inteiro (gestão). */
    markProjectNoShow: asyncHandler(async (req: Request, res: Response) => {
        const data = await markProjectNoShowService({ event: req.event!, projectId: req.params.projectId, actingUid: req.user!.uid });
        return handleSuccess({ res, message: "Projeto marcado como não compareceu.", data, type: "evaluation" });
    }),

    /** PATCH /events/:eventId/evaluations/:evaluationId/timer { action } — cronômetro (avaliador; zerar: gestão). */
    controlTimer: asyncHandler(async (req: Request, res: Response) => {
        const { action } = EvaluationTimerDto.parse(req.body);
        const data = await controlEventEvaluationTimerService(req.event!, req.user!.uid, req.params.evaluationId, action);
        return handleSuccess({ res, message: "Cronômetro atualizado.", data, type: "evaluation" });
    }),

    listForManagement: asyncHandler(async (req: Request, res: Response) => {
        const eventId = req.params.eventId;
        const { page, limit } = parsePageLimit(req);
        const result = await listEventEvaluationsForManagementService({
            eventId,
            search: typeof req.query.search === "string" ? req.query.search : undefined,
            evaluatorId: typeof req.query.evaluatorId === "string" ? req.query.evaluatorId : undefined,
            projectId: typeof req.query.projectId === "string" ? req.query.projectId : undefined,
            formAssignmentId: typeof req.query.formAssignmentId === "string" ? req.query.formAssignmentId : undefined,
            status: typeof req.query.status === "string" ? (req.query.status as EvaluationStatus) : undefined,
            page,
            limit,
        });
        const { items, ...meta } = result;
        return handleSuccess({ res, data: items, meta, type: "evaluation" });
    }),
};

/** Mounted em /events/:eventId/open-assignments — auto-avaliação em vínculos abertos. */
export const openAssignmentController = {
    list: asyncHandler(async (req: Request, res: Response) => {
        const result = await listOpenAssignmentsService({ event: req.event!, uid: req.user!.uid });
        return handleSuccess({ res, data: result, type: "evaluation" });
    }),

    claim: asyncHandler(async (req: Request, res: Response) => {
        const result = await claimEvaluationService({
            event: req.event!,
            formAssignmentId: req.params.formAssignmentId,
            uid: req.user!.uid,
        });
        return handleSuccess({
            res,
            status: result.created ? 201 : 200,
            message: result.created ? "Avaliação criada" : "Você já tem esta avaliação",
            data: result,
            type: "evaluation",
        });
    }),

    setClosed: asyncHandler(async (req: Request, res: Response) => {
        const { closed, formAssignmentIds } = openAssignmentClosureSchema.parse(req.body);
        const result = await setOpenAssignmentsClosedService({ event: req.event!, uid: req.user!.uid, closed, formAssignmentIds });
        return handleSuccess({ res, message: closed ? "Vagas encerradas" : "Vagas reabertas", data: result, type: "evaluation" });
    }),

    release: asyncHandler(async (req: Request, res: Response) => {
        await releaseClaimService({ event: req.event!, formAssignmentId: req.params.formAssignmentId, uid: req.user!.uid });
        return handleSuccess({ res, message: "Você desistiu da vaga", data: null, type: "evaluation" });
    }),
};
