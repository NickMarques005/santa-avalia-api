import { Types } from "mongoose";
import { EvaluationModel } from "../models/evaluation.model";
import {
    EvaluationContextType,
    EvaluationGradeSource,
    EvaluationStatus,
    IEvaluation,
    IEvaluationAnswer,
} from "@app-types/models/evaluation.model.types";

export const createEvaluation = (payload: Partial<IEvaluation> & { createdBy?: Types.ObjectId | null }) =>
    EvaluationModel.create(payload);

/**
 * Bulk-create usado pelo gatilho `event-start` (4.1) e por abertura de round
 * (4.2) — `ordered: false` para que 1 duplicata (índice único
 * formAssignmentId+evaluatorId+round, ex: reentrância do worker) não aborte
 * o restante do lote.
 */
export const createManyEvaluations = async (
    payloads: (Partial<IEvaluation> & { createdBy?: Types.ObjectId | null })[],
) => {
    if (payloads.length === 0) return [];
    try {
        return await EvaluationModel.insertMany(payloads, { ordered: false });
    } catch (err: any) {
        // BulkWriteError com writeErrors parciais — mongoose ainda expõe os docs
        // inseridos com sucesso em `insertedDocs`.
        if (err?.insertedDocs) return err.insertedDocs;
        throw err;
    }
};

export const findEvaluationById = (id: string) => EvaluationModel.findById(id);

export const findEvaluationByIdForEvent = (id: string, eventId: string) =>
    EvaluationModel.findOne({ _id: id, eventId });

/**
 * Filtros genéricos — `eventId` NÃO é obrigatório (diferente da versão
 * antiga `FindForEvaluatorOpts`): alimenta tanto `GET /evaluations/mine`
 * (cross-evento/cross-contexto, `evaluatorId` sempre setado pelo service)
 * quanto `GET /events/:eventId/evaluations` (visão de gestão de 1 evento,
 * `eventId` sempre setado, `evaluatorId` opcional).
 */
export interface FindEvaluationsPagedOpts {
    eventId?: string;
    presentationId?: string;
    evaluatorId?: string;
    projectId?: string;
    formAssignmentId?: string;
    contextType?: EvaluationContextType;
    status?: EvaluationStatus;
    /** Vários status de uma vez (ex.: "ativas" = available + in_progress); vence `status` quando as duas vierem. */
    statuses?: EvaluationStatus[];
    round?: number;
    page: number;
    limit: number;
}

export const findEvaluationsPaged = async (opts: FindEvaluationsPagedOpts) => {
    const query: Record<string, unknown> = {};
    if (opts.eventId) query.eventId = opts.eventId;
    if (opts.presentationId) query.presentationId = opts.presentationId;
    if (opts.evaluatorId) query.evaluatorId = opts.evaluatorId;
    if (opts.projectId) query.projectId = opts.projectId;
    if (opts.formAssignmentId) query.formAssignmentId = opts.formAssignmentId;
    if (opts.contextType) query.contextType = opts.contextType;
    if (opts.statuses?.length) query.status = { $in: opts.statuses };
    else if (opts.status) query.status = opts.status;
    if (opts.round) query.round = opts.round;

    const skip = (opts.page - 1) * opts.limit;
    const [items, total] = await Promise.all([
        EvaluationModel.find(query).sort({ createdAt: -1 }).skip(skip).limit(opts.limit).lean().exec(),
        EvaluationModel.countDocuments(query).exec(),
    ]);
    return { items, total, page: opts.page, limit: opts.limit, totalPages: Math.ceil(total / opts.limit) };
};

/**
 * Contagens por status + overdue (scheduledAt no passado, ainda não
 * terminal) de TODAS as evaluations do avaliador, cross-evento/contexto —
 * alimenta `GET /evaluations/overview-summary` (mesmo espírito de
 * `TaskRepository.getOverviewCounts`).
 */
export const getEvaluationsOverviewCounts = async (evaluatorId: string) => {
    const evaluatorObjectId = new Types.ObjectId(evaluatorId);
    const [statusRows, overdueCount] = await Promise.all([
        EvaluationModel.aggregate([
            { $match: { evaluatorId: evaluatorObjectId } },
            { $group: { _id: "$status", count: { $sum: 1 } } },
        ]),
        EvaluationModel.countDocuments({
            evaluatorId: evaluatorObjectId,
            status: { $nin: ["completed", "not_evaluated", "no_show"] },
            scheduledAt: { $ne: null, $lt: new Date() },
        }),
    ]);
    return { statusRows: statusRows as { _id: EvaluationStatus; count: number }[], overdueCount };
};

export const updateEvaluationAnswers = (
    id: string,
    updates: { answers?: IEvaluationAnswer[]; generalFeedback?: string; status?: EvaluationStatus },
) => EvaluationModel.findByIdAndUpdate(id, { $set: updates }, { new: true });

/** `finalGrade/finalPercentage/gradeSource` saem juntos e `null` = sem nota (nunca 0 por ausência). */
export const submitEvaluation = (
    id: string,
    updates: {
        answers: IEvaluationAnswer[];
        generalFeedback?: string;
        finalGrade: number | null;
        finalPercentage: number | null;
        gradeSource: EvaluationGradeSource | null;
    },
) =>
    EvaluationModel.findByIdAndUpdate(
        id,
        { $set: { ...updates, status: "completed" as EvaluationStatus } },
        { new: true },
    );

export const setEvaluationNoShow = (id: string) =>
    EvaluationModel.findByIdAndUpdate(id, { $set: { status: "no_show" as EvaluationStatus } }, { new: true });

export const lockEvaluation = (id: string, lockedById: Types.ObjectId | null) =>
    EvaluationModel.findByIdAndUpdate(id, { $set: { lockedAt: new Date(), lockedById } }, { new: true });

/** Descarta da consolidação (decisão do organizador). O motivo é interno — nunca vai ao avaliador. */
export const discardEvaluation = (id: string, discardedById: Types.ObjectId | null, reason?: string) =>
    EvaluationModel.findByIdAndUpdate(
        id,
        { $set: { discarded: true, discardedAt: new Date(), discardedById, discardReason: reason?.trim() || null } },
        { new: true },
    );

export const restoreDiscardedEvaluation = (id: string) =>
    EvaluationModel.findByIdAndUpdate(
        id,
        { $set: { discarded: false, discardedAt: null, discardedById: null, discardReason: null } },
        { new: true },
    );

/**
 * Remove o bloqueio manual. Com `reopenTo` a avaliação também é REABERTA: o status volta para `reopenTo` e a nota
 * (`finalGrade/finalPercentage/gradeSource`) é limpa — o envio anterior deixa de valer até um novo envio.
 */
export const unlockEvaluation = (id: string, reopenTo?: EvaluationStatus) =>
    EvaluationModel.findByIdAndUpdate(
        id,
        {
            $set: {
                lockedAt: null,
                lockedById: null,
                ...(reopenTo ? { status: reopenTo, finalGrade: null, finalPercentage: null, gradeSource: null } : {}),
            },
        },
        { new: true },
    );

export const findEvaluationsByFormAssignmentAndRound = (formAssignmentId: string, round: number) =>
    EvaluationModel.find({ formAssignmentId, round }).lean();

/** Só quem/status/descarte das avaliações do round (sem respostas) — alimenta o `hasCompleted` do bundle do detalhe. */
export const findEvaluationStatusesByFormAssignmentAndRound = (formAssignmentId: string, round: number) =>
    EvaluationModel.find({ formAssignmentId: new Types.ObjectId(formAssignmentId), round })
        .select("evaluatorId status discarded")
        .lean()
        .exec();

export const countNonTerminalByFormAssignmentAndRound = (formAssignmentId: string, round: number) =>
    EvaluationModel.countDocuments({
        formAssignmentId,
        round,
        status: { $nin: ["completed", "not_evaluated", "no_show"] },
    });

export const findLatestRoundByFormAssignment = async (formAssignmentId: string): Promise<number> => {
    const latest = await EvaluationModel.findOne({ formAssignmentId }).sort({ round: -1 }).select("round").lean();
    return latest?.round ?? 0;
};

/** Resumo por round (contagens de status) — alimenta `GET .../rounds`. */
export const aggregateRoundsSummaryByFormAssignment = (formAssignmentId: string) =>
    EvaluationModel.aggregate([
        { $match: { formAssignmentId: new Types.ObjectId(formAssignmentId) } },
        {
            $group: {
                _id: "$round",
                total: { $sum: 1 },
                completed: { $sum: { $cond: [{ $eq: ["$status", "completed"] }, 1, 0] } },
                notEvaluated: { $sum: { $cond: [{ $eq: ["$status", "not_evaluated"] }, 1, 0] } },
                noShow: { $sum: { $cond: [{ $eq: ["$status", "no_show"] }, 1, 0] } },
            },
        },
        { $sort: { _id: 1 } },
    ]);

/** Avaliações (não descartadas) do evento nos status dados — guarda de despublicação do evento. */
export const countEvaluationsByEventAndStatuses = (eventId: string, statuses: EvaluationStatus[]) =>
    EvaluationModel.countDocuments({
        eventId: new Types.ObjectId(eventId),
        status: { $in: statuses },
        discarded: { $ne: true },
    }).exec();

/** Avaliações (não descartadas) do projeto nos status dados — guarda de despublicação do projeto. */
export const countEvaluationsByProjectAndStatuses = (projectId: string, statuses: EvaluationStatus[]) =>
    EvaluationModel.countDocuments({
        projectId: new Types.ObjectId(projectId),
        status: { $in: statuses },
        discarded: { $ne: true },
    }).exec();

/** ids (string) dos projetos do evento com ao menos 1 avaliação (não descartada) nos status dados — 1 query pra listagem inteira. */
export const findProjectIdsWithEvaluationStatusesByEvent = async (
    eventId: string,
    statuses: EvaluationStatus[],
): Promise<string[]> => {
    const ids = await EvaluationModel.distinct("projectId", {
        eventId: new Types.ObjectId(eventId),
        status: { $in: statuses },
        discarded: { $ne: true },
    }).exec();
    return ids.map((id) => String(id));
};

/** Avaliações (não descartadas) dos vínculos nos status dados — guarda de desvinculação. */
export const countEvaluationsByFormAssignmentsAndStatuses = (formAssignmentIds: string[], statuses: EvaluationStatus[]) =>
    EvaluationModel.countDocuments({
        formAssignmentId: { $in: formAssignmentIds.map((id) => new Types.ObjectId(id)) },
        status: { $in: statuses },
        discarded: { $ne: true },
    }).exec();

/** ids (string) dos vínculos, dentre os dados, com ao menos 1 avaliação (não descartada) nos status dados — 1 query pro lote. */
export const findFormAssignmentIdsWithEvaluationStatuses = async (
    formAssignmentIds: string[],
    statuses: EvaluationStatus[],
): Promise<Set<string>> => {
    if (formAssignmentIds.length === 0) return new Set();
    const ids = await EvaluationModel.distinct("formAssignmentId", {
        formAssignmentId: { $in: formAssignmentIds.map((id) => new Types.ObjectId(id)) },
        status: { $in: statuses },
        discarded: { $ne: true },
    }).exec();
    return new Set(ids.map((id) => String(id)));
};

/** ids (string) dos avaliadores com ao menos 1 avaliação (não descartada) no evento — destinatários dos avisos de ciclo de vida. */
export const findEvaluatorIdsByEvent = async (eventId: string): Promise<string[]> => {
    const ids = await EvaluationModel.distinct("evaluatorId", {
        eventId: new Types.ObjectId(eventId),
        discarded: { $ne: true },
    }).exec();
    return ids.map((id) => String(id));
};

/**
 * Contagem de avaliações do evento nos status dados, por (avaliador, status) — 1 aggregate pro evento inteiro.
 * Alimenta o "falta pouco" (#10) e o resumo de pendências de encerrar/cancelar.
 */
export const countEvaluationsByEvaluatorAndStatusForEvent = async (
    eventId: string,
    statuses: EvaluationStatus[],
): Promise<{ evaluatorId: string; status: EvaluationStatus; count: number }[]> => {
    const rows = await EvaluationModel.aggregate<{ _id: { evaluatorId: Types.ObjectId; status: EvaluationStatus }; count: number }>([
        {
            $match: {
                eventId: new Types.ObjectId(eventId),
                status: { $in: statuses },
                discarded: { $ne: true },
            },
        },
        { $group: { _id: { evaluatorId: "$evaluatorId", status: "$status" }, count: { $sum: 1 } } },
    ]);
    return rows.map((row) => ({ evaluatorId: String(row._id.evaluatorId), status: row._id.status, count: row.count }));
};

/**
 * Base do painel do live: avaliações (não descartadas) do evento agrupadas por projeto × status. Uma linha por
 * par — no máximo ~8 por projeto —, não uma por avaliação, então é leve o bastante para recalcular a cada
 * `event:progress`.
 */
export const aggregateEvaluationStatusByProjectForEvent = async (
    eventId: string,
): Promise<{ projectId: string; status: EvaluationStatus; count: number }[]> => {
    const rows = await EvaluationModel.aggregate<{ _id: { projectId: Types.ObjectId; status: EvaluationStatus }; count: number }>([
        { $match: { eventId: new Types.ObjectId(eventId), discarded: { $ne: true } } },
        { $group: { _id: { projectId: "$projectId", status: "$status" }, count: { $sum: 1 } } },
    ]);
    return rows.map((row) => ({ projectId: String(row._id.projectId), status: row._id.status, count: row.count }));
};

/** Avaliadores distintos com ao menos uma avaliação (não descartada) no evento. */
export const countDistinctEvaluatorsForEvent = async (eventId: string): Promise<number> => {
    const rows = await EvaluationModel.aggregate<{ n: number }>([
        { $match: { eventId: new Types.ObjectId(eventId), discarded: { $ne: true } } },
        { $group: { _id: "$evaluatorId" } },
        { $count: "n" },
    ]);
    return rows[0]?.n ?? 0;
};

/** Avaliações CONCLUÍDAS de 1 avaliador no evento, por projeto — estatísticas pessoais do live. */
export const aggregateCompletedByProjectForEvaluator = async (
    eventId: string,
    evaluatorId: string,
): Promise<{ projectId: string; count: number }[]> => {
    const rows = await EvaluationModel.aggregate<{ _id: Types.ObjectId; count: number }>([
        {
            $match: {
                eventId: new Types.ObjectId(eventId),
                evaluatorId: new Types.ObjectId(evaluatorId),
                status: "completed",
                discarded: { $ne: true },
            },
        },
        { $group: { _id: "$projectId", count: { $sum: 1 } } },
    ]);
    return rows.map((row) => ({ projectId: String(row._id), count: row.count }));
};

/**
 * Avaliações (não descartadas) do evento SEM o conteúdo — nada de `answers`, `generalFeedback` ou `finalGrade`.
 * É a única leitura de avaliação alheia que o live faz: andamento sim, respostas e nota não.
 */
export const findEvaluationSummariesByEvent = (eventId: string, opts: { evaluatorId?: string; statuses?: EvaluationStatus[] } = {}) => {
    const query: Record<string, unknown> = { eventId: new Types.ObjectId(eventId), discarded: { $ne: true } };
    if (opts.evaluatorId) query.evaluatorId = new Types.ObjectId(opts.evaluatorId);
    if (opts.statuses?.length) query.status = { $in: opts.statuses };
    return EvaluationModel.find(query)
        .select("contextType eventId formId projectId formAssignmentId evaluatorId round status scheduledAt lockedAt lockedById createdAt updatedAt")
        .lean()
        .exec();
};

/** Avaliações (não descartadas) do formulário nos status dados — guarda de exclusão do formulário. */
export const countEvaluationsByFormAndStatuses = (formId: string, statuses: EvaluationStatus[]) =>
    EvaluationModel.countDocuments({
        formId: new Types.ObjectId(formId),
        status: { $in: statuses },
        discarded: { $ne: true },
    }).exec();

/**
 * Remove as avaliações do projeto nos status dados (quem chama passa só os pendentes) — usado ao despublicar o
 * projeto. `not_evaluated`/`no_show` ficam como histórico; as iniciadas nunca são apagadas por aqui.
 */
export const deleteEvaluationsByProjectAndStatuses = async (projectId: string, statuses: EvaluationStatus[]) => {
    const result = await EvaluationModel.deleteMany({
        projectId: new Types.ObjectId(projectId),
        status: { $in: statuses },
    }).exec();
    return result.deletedCount ?? 0;
};

/** Idem, no escopo do evento inteiro — usado ao despublicar o evento. */
export const deleteEvaluationsByEventAndStatuses = async (eventId: string, statuses: EvaluationStatus[]) => {
    const result = await EvaluationModel.deleteMany({
        eventId: new Types.ObjectId(eventId),
        status: { $in: statuses },
    }).exec();
    return result.deletedCount ?? 0;
};

/**
 * Cascata de desvinculação: o vínculo deixa de existir, então nada que aponte pra ele pode sobrar — apaga tudo
 * que NÃO é trabalho válido de avaliador (status não iniciados, ou qualquer avaliação já `discarded`). As
 * iniciadas e não descartadas são barradas ANTES pelos services (`countByFormAssignmentsAndStatuses`).
 */
export const deleteNonStartedEvaluationsByFormAssignments = async (
    formAssignmentIds: string[],
    startedStatuses: EvaluationStatus[],
) => {
    if (formAssignmentIds.length === 0) return 0;
    const result = await EvaluationModel.deleteMany({
        formAssignmentId: { $in: formAssignmentIds.map((id) => new Types.ObjectId(id)) },
        $or: [{ status: { $nin: startedStatuses } }, { discarded: true }],
    }).exec();
    return result.deletedCount ?? 0;
};

/** O avaliador saiu do evento: apaga as avaliações dele que ainda não começaram (`scheduled`/`available`) — sem trabalho a perder. */
export const deletePendingEvaluationsByEvaluatorForEvent = async (eventId: string, evaluatorId: string, pendingStatuses: EvaluationStatus[]) => {
    const result = await EvaluationModel.deleteMany({
        eventId: new Types.ObjectId(eventId),
        evaluatorId: new Types.ObjectId(evaluatorId),
        status: { $in: pendingStatuses },
    }).exec();
    return result.deletedCount ?? 0;
};

/**
 * O avaliador saiu com avaliação em andamento: ela nunca será enviada, então vira `not_evaluated` (terminal) — as
 * respostas ficam guardadas para auditoria e a avaliação sai de "pendentes".
 */
export const closeInProgressEvaluationsByEvaluatorForEvent = async (eventId: string, evaluatorId: string) => {
    const result = await EvaluationModel.updateMany(
        { eventId: new Types.ObjectId(eventId), evaluatorId: new Types.ObjectId(evaluatorId), status: "in_progress" },
        { $set: { status: "not_evaluated" as EvaluationStatus } },
    ).exec();
    return result.modifiedCount;
};

export const EvaluationsRepository = {
    countByFormAssignmentsAndStatuses: countEvaluationsByFormAssignmentsAndStatuses,
    countByFormAndStatuses: countEvaluationsByFormAndStatuses,
    findEvaluatorIdsByEvent,
    countByEvaluatorAndStatusForEvent: countEvaluationsByEvaluatorAndStatusForEvent,
    aggregateStatusByProjectForEvent: aggregateEvaluationStatusByProjectForEvent,
    countDistinctEvaluatorsForEvent,
    aggregateCompletedByProjectForEvaluator,
    findSummariesByEvent: findEvaluationSummariesByEvent,
    findFormAssignmentIdsWithStatuses: findFormAssignmentIdsWithEvaluationStatuses,
    deleteByProjectAndStatuses: deleteEvaluationsByProjectAndStatuses,
    deleteByEventAndStatuses: deleteEvaluationsByEventAndStatuses,
    deleteNonStartedByFormAssignments: deleteNonStartedEvaluationsByFormAssignments,
    deletePendingByEvaluatorForEvent: deletePendingEvaluationsByEvaluatorForEvent,
    closeInProgressByEvaluatorForEvent: closeInProgressEvaluationsByEvaluatorForEvent,
    countByEventAndStatuses: countEvaluationsByEventAndStatuses,
    countByProjectAndStatuses: countEvaluationsByProjectAndStatuses,
    findProjectIdsWithStatusesByEvent: findProjectIdsWithEvaluationStatusesByEvent,
    createEvaluation,
    createManyEvaluations,
    findEvaluationById,
    findEvaluationByIdForEvent,
    findEvaluationsPaged,
    getEvaluationsOverviewCounts,
    updateEvaluationAnswers,
    submitEvaluation,
    setEvaluationNoShow,
    lockEvaluation,
    unlockEvaluation,
    discardEvaluation,
    restoreDiscardedEvaluation,
    findEvaluationsByFormAssignmentAndRound,
    findStatusesByFormAssignmentAndRound: findEvaluationStatusesByFormAssignmentAndRound,
    countNonTerminalByFormAssignmentAndRound,
    findLatestRoundByFormAssignment,
    aggregateRoundsSummaryByFormAssignment,
};
