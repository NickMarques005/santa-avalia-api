import { Types } from "mongoose";
import { NotFoundError } from "@utils/errors";
import { EvaluationsRepository, type EvaluationScopeFilter } from "../repositories/evaluations.repository";
import { resolveUserObjectId } from "@utils/helpers/user/resolveUserObjectId.helper";
import { Evaluation, EvaluationsOverviewSummary } from "@app-types/features/evaluation/evaluation.types";
import { EvaluationContextType, EvaluationStatus } from "@domains/evaluations/models/evaluation.model.types";
import { toEvaluatorView } from "../utils/evaluationVisibility.helper";
import { assertCanManageEvaluation, deriveStatuses, fmt, fmtWithDisplayNames, resolveEvaluationSearch, resolveStatusFilter } from "./evaluation.shared";

/** Dono da avaliação ou quem gerencia avaliações do evento; `isSelf` diz qual dos dois. */
export const assertCanViewEvaluation = async (
    found: { evaluatorId: Types.ObjectId | null; contextType: EvaluationContextType; eventId?: Types.ObjectId | null },
    requesterUid: string,
): Promise<{ isSelf: boolean }> => {
    const selfId = await resolveUserObjectId(requesterUid);
    const isSelf = !!selfId && !!found.evaluatorId && String(found.evaluatorId) === String(selfId);
    if (!isSelf) await assertCanManageEvaluation(found, requesterUid);
    return { isSelf };
};

export interface ListMyEvaluationsOpts {
    requesterUid: string;
    /** Nome do projeto. */
    search?: string;
    eventId?: string;
    presentationId?: string;
    projectId?: string;
    formAssignmentId?: string;
    contextType?: EvaluationContextType;
    status?: EvaluationStatus;
    /** Vários status de uma vez (vence `status`). */
    statuses?: EvaluationStatus[];
    page: number;
    limit: number;
}

/** `GET /evaluations/mine` — cross-evento e cross-apresentação, sempre escopado ao próprio avaliador. */
export const listMyEvaluationsService = async (opts: ListMyEvaluationsOpts) => {
    const selfId = await resolveUserObjectId(opts.requesterUid);
    if (!selfId) throw new NotFoundError("Usuário não encontrado.");

    const scope: EvaluationScopeFilter = {
        evaluatorId: String(selfId),
        eventId: opts.eventId,
        presentationId: opts.presentationId,
        projectId: opts.projectId,
        formAssignmentId: opts.formAssignmentId,
        contextType: opts.contextType,
    };
    const statusFilter = await resolveStatusFilter(scope, opts.statuses ?? (opts.status ? [opts.status] : undefined));
    const result = await EvaluationsRepository.findEvaluationsPaged({
        ...scope,
        ...statusFilter,
        ...(await resolveEvaluationSearch(opts.search, { eventId: opts.eventId, byEvaluator: false })),
        page: opts.page,
        limit: opts.limit,
    });
    return { ...result, items: (await fmtWithDisplayNames(result.items)).map(toEvaluatorView) };
};

export interface ListEventEvaluationsForManagementOpts {
    eventId: string;
    evaluatorId?: string;
    projectId?: string;
    formAssignmentId?: string;
    status?: EvaluationStatus;
    /** Nome do projeto ou do avaliador. */
    search?: string;
    page: number;
    limit: number;
}

/**
 * `GET /events/:eventId/evaluations` — visão de gestão de TODAS as
 * evaluations de 1 evento. Gate de permissão (`canManageEvaluations` ou
 * organizador) já é feito na rota (`requireEventPermission`), não aqui.
 */
export const listEventEvaluationsForManagementService = async (opts: ListEventEvaluationsForManagementOpts) => {
    const scope: EvaluationScopeFilter = {
        eventId: opts.eventId,
        evaluatorId: opts.evaluatorId,
        projectId: opts.projectId,
        formAssignmentId: opts.formAssignmentId,
    };
    const statusFilter = await resolveStatusFilter(scope, opts.status ? [opts.status] : undefined);
    const result = await EvaluationsRepository.findEvaluationsPaged({
        ...scope,
        ...statusFilter,
        ...(await resolveEvaluationSearch(opts.search, { eventId: opts.eventId, byEvaluator: true })),
        page: opts.page,
        limit: opts.limit,
    });
    return { ...result, items: await fmtWithDisplayNames(result.items) };
};

/** `GET /evaluations/overview-summary` — resumo cross-evento/contexto (mesmo espírito de `TasksOverviewSummary`). */
export const getEvaluationsOverviewSummaryService = async (requesterUid: string): Promise<EvaluationsOverviewSummary> => {
    const emptySummary: EvaluationsOverviewSummary = {
        totalCount: 0,
        pendingCount: 0,
        completedCount: 0,
        noShowCount: 0,
        overdueCount: 0,
    };

    const selfId = await resolveUserObjectId(requesterUid);
    if (!selfId) return emptySummary;

    const { statusRows, overdueCount } = await EvaluationsRepository.getEvaluationsOverviewCounts(String(selfId));
    const countByStatus = new Map(statusRows.map((r) => [r._id, r.count]));
    const pendingCount =
        (countByStatus.get("scheduled") ?? 0) +
        (countByStatus.get("available") ?? 0) +
        (countByStatus.get("in_progress") ?? 0);
    const totalCount = Array.from(countByStatus.values()).reduce((sum, count) => sum + count, 0);

    return {
        totalCount,
        pendingCount,
        completedCount: countByStatus.get("completed") ?? 0,
        noShowCount: countByStatus.get("no_show") ?? 0,
        overdueCount,
    };
};

export const getEvaluationByIdService = async (id: string, requesterUid: string): Promise<Evaluation> => {
    const found = await EvaluationsRepository.findEvaluationById(id);
    if (!found) throw new NotFoundError("Avaliação não encontrada.");

    const { isSelf } = await assertCanViewEvaluation(found, requesterUid);
    const [status] = await deriveStatuses([found]);
    const evaluation = { ...fmt(found), status };
    return isSelf ? toEvaluatorView(evaluation) : evaluation;
};
