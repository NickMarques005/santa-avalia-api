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
    /**
     * Filtro que inclui status DERIVADOS (`scheduled`/`available`/`overdue` dependem do relógio × janela da sessão):
     * o service resolve quais ids casam; aqui vira "status gravado em `statuses` OU _id em `ids`". Vence `status`/`statuses`.
     */
    derivedMatch?: { statuses: EvaluationStatus[]; ids: string[] };
    round?: number;
    page: number;
    limit: number;
}

/** Filtros de escopo (tudo menos status/paginação) — compartilhado pela listagem e pela resolução do filtro derivado. */
export type EvaluationScopeFilter = Pick<
    FindEvaluationsPagedOpts,
    "eventId" | "presentationId" | "evaluatorId" | "projectId" | "formAssignmentId" | "contextType" | "round"
>;

const buildScopeQuery = (opts: EvaluationScopeFilter): Record<string, unknown> => {
    const query: Record<string, unknown> = {};
    if (opts.eventId) query.eventId = opts.eventId;
    if (opts.presentationId) query.presentationId = opts.presentationId;
    if (opts.evaluatorId) query.evaluatorId = opts.evaluatorId;
    if (opts.projectId) query.projectId = opts.projectId;
    if (opts.formAssignmentId) query.formAssignmentId = opts.formAssignmentId;
    if (opts.contextType) query.contextType = opts.contextType;
    if (opts.round) query.round = opts.round;
    return query;
};

/** Avaliações ainda NÃO iniciadas (gravadas `scheduled`/`available`) do escopo — base para derivar `scheduled`/`available`/`overdue`. */
export const findNotStartedForFilter = (opts: EvaluationScopeFilter) =>
    EvaluationModel.find({ ...buildScopeQuery(opts), status: { $in: ["scheduled", "available"] } })
        .select("_id formAssignmentId status")
        .lean()
        .exec();

/** Não iniciadas (não descartadas) do evento agrupadas por vínculo × status gravado — base da contagem de atrasadas do painel. */
export const aggregateNotStartedByAssignmentForEvent = async (
    eventId: string,
): Promise<{ formAssignmentId: string; status: EvaluationStatus; count: number }[]> => {
    const rows = await EvaluationModel.aggregate<{ _id: { formAssignmentId: Types.ObjectId; status: EvaluationStatus }; count: number }>([
        { $match: { eventId: new Types.ObjectId(eventId), discarded: { $ne: true }, status: { $in: ["scheduled", "available"] } } },
        { $group: { _id: { formAssignmentId: "$formAssignmentId", status: "$status" }, count: { $sum: 1 } } },
    ]);
    return rows.map((row) => ({ formAssignmentId: String(row._id.formAssignmentId), status: row._id.status, count: row.count }));
};

export const findEvaluationsPaged = async (opts: FindEvaluationsPagedOpts) => {
    const query = buildScopeQuery(opts);
    if (opts.derivedMatch) {
        query.$or = [{ status: { $in: opts.derivedMatch.statuses } }, { _id: { $in: opts.derivedMatch.ids } }];
    } else if (opts.statuses?.length) query.status = { $in: opts.statuses };
    else if (opts.status) query.status = opts.status;

    const skip = (opts.page - 1) * opts.limit;
    const [items, total] = await Promise.all([
        EvaluationModel.find(query).sort({ createdAt: -1 }).skip(skip).limit(opts.limit).lean().exec(),
        EvaluationModel.countDocuments(query).exec(),
    ]);
    return { items, total, page: opts.page, limit: opts.limit, totalPages: Math.ceil(total / opts.limit) };
};

/**
 * Avaliações (não descartadas) mais recentes do evento + total — alimenta o
 * resumo de recursos do `GET /events/:id/view` e a listagem paginada dele
 * (`/view/resources/evaluations`, via `skip`). Só as colunas que o resumo
 * usa; `_id` desempata porque o bulk-create grava o mesmo `createdAt`.
 */
export const findEventEvaluationsForSummary = async (eventId: string, limit: number, skip = 0) => {
    const query = { eventId: new Types.ObjectId(eventId), discarded: { $ne: true } };
    const [items, total] = await Promise.all([
        EvaluationModel.find(query)
            .sort({ createdAt: -1, _id: -1 })
            .skip(skip)
            .limit(limit)
            .select("projectId formId status finalGrade")
            .lean()
            .exec(),
        EvaluationModel.countDocuments(query).exec(),
    ]);
    return { items, total };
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
    updates: { answers?: IEvaluationAnswer[]; generalFeedback?: string; status?: EvaluationStatus; startedLate?: boolean },
) => EvaluationModel.findByIdAndUpdate(id, { $set: updates }, { new: true });

/** `finalGrade/finalPercentage/gradeSource` saem juntos e `null` = sem nota (nunca 0 por ausência). */
export const submitEvaluation = (
    id: string,
    updates: {
        answers: IEvaluationAnswer[];
        generalFeedback?: string;
        startedLate?: boolean;
        finalGrade: number | null;
        finalPercentage: number | null;
        gradeSource: EvaluationGradeSource | null;
    },
) =>
    EvaluationModel.findByIdAndUpdate(
        id,
        { $set: { ...updates, status: "completed" as EvaluationStatus, submittedAt: new Date() } },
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
                ...(reopenTo ? { status: reopenTo, submittedAt: null, finalGrade: null, finalPercentage: null, gradeSource: null } : {}),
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

/** O avaliador já ENVIOU alguma avaliação deste projeto no evento (base de "ver o resultado do projeto que avaliei"). */
export const hasCompletedEvaluationOnProject = async (eventId: string, projectId: string, evaluatorId: string): Promise<boolean> =>
    !!(await EvaluationModel.exists({
        eventId: new Types.ObjectId(eventId),
        projectId: new Types.ObjectId(projectId),
        evaluatorId: new Types.ObjectId(evaluatorId),
        status: "completed",
    }));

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

/** ids (string) dos projetos do evento com ao menos 1 avaliação concluída, não descartada, com comentário geral (Fase 6 — aviso #21). */
export const findProjectIdsWithFeedback = async (eventId: string): Promise<string[]> => {
    const ids = await EvaluationModel.distinct("projectId", {
        eventId: new Types.ObjectId(eventId),
        status: "completed",
        discarded: { $ne: true },
        generalFeedback: { $regex: /\S/ },
    }).exec();
    return ids.map((id) => String(id));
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

/**
 * Avaliações CONCLUÍDAS (não descartadas) por formulário, num lote de forms — 1 aggregate pra página inteira.
 * É a "quantidade de respostas" que a gestão mostra: avaliação enviada, não rascunho/ausência.
 * Formulário sem nenhuma concluída simplesmente não aparece no mapa (quem consome assume 0).
 */
export const countCompletedEvaluationsByForms = async (formIds: string[]): Promise<Map<string, number>> => {
    if (formIds.length === 0) return new Map();
    const rows = await EvaluationModel.aggregate<{ _id: Types.ObjectId; count: number }>([
        {
            $match: {
                formId: { $in: formIds.map((id) => new Types.ObjectId(id)) },
                status: "completed",
                discarded: { $ne: true },
            },
        },
        { $group: { _id: "$formId", count: { $sum: 1 } } },
    ]);
    return new Map(rows.map((row) => [String(row._id), row.count]));
};

/**
 * Resumo de respostas de um conjunto de formulários para o painel de "Formulários" — 1 aggregate ($facet):
 * - `totals`: concluídas e "elegíveis" (tudo que já abriu: exclui `scheduled`) — base da taxa de resposta;
 * - `current`/`previous`: o mesmo par nas janelas `updatedAt >= currentStart` e `[previousStart, currentStart)`;
 * - `daily`: concluídas por dia (YYYY-MM-DD no `timezone`) desde `currentStart`;
 * - `completedFormIds`: formulários com ao menos uma resposta concluída.
 * A data de referência é `submittedAt` nas concluídas (legadas sem o campo: `updatedAt`) e `updatedAt` nas demais.
 * Descartadas ficam de fora, como em `countCompletedEvaluationsByForms`.
 */
export interface FormsResponsesSummary {
    totals: { completed: number; eligible: number };
    current: { completed: number; eligible: number };
    previous: { completed: number; eligible: number };
    daily: { day: string; count: number }[];
    completedFormIds: string[];
}

export const aggregateResponsesSummaryByForms = async (
    formIds: string[],
    currentStart: Date,
    previousStart: Date,
    timezone: string,
): Promise<FormsResponsesSummary> => {
    const empty = { completed: 0, eligible: 0 };
    if (formIds.length === 0) {
        return { totals: empty, current: empty, previous: empty, daily: [], completedFormIds: [] };
    }
    const sums = { completed: { $sum: { $cond: [{ $eq: ["$status", "completed"] }, 1, 0] } }, eligible: { $sum: 1 } };
    const [row] = await EvaluationModel.aggregate<{
        totals: { completed: number; eligible: number }[];
        windows: { _id: "current" | "previous"; completed: number; eligible: number }[];
        daily: { _id: string; count: number }[];
        completedFormIds: { _id: Types.ObjectId }[];
    }>([
        {
            $match: {
                formId: { $in: formIds.map((id) => new Types.ObjectId(id)) },
                discarded: { $ne: true },
                status: { $ne: "scheduled" },
            },
        },
        {
            $addFields: {
                refAt: { $cond: [{ $eq: ["$status", "completed"] }, { $ifNull: ["$submittedAt", "$updatedAt"] }, "$updatedAt"] },
            },
        },
        {
            $facet: {
                totals: [{ $group: { _id: null, ...sums } }],
                windows: [
                    { $match: { refAt: { $gte: previousStart } } },
                    { $group: { _id: { $cond: [{ $gte: ["$refAt", currentStart] }, "current", "previous"] }, ...sums } },
                ],
                daily: [
                    { $match: { status: "completed", refAt: { $gte: currentStart } } },
                    { $group: { _id: { $dateToString: { format: "%Y-%m-%d", date: "$refAt", timezone } }, count: { $sum: 1 } } },
                ],
                completedFormIds: [{ $match: { status: "completed" } }, { $group: { _id: "$formId" } }],
            },
        },
    ]);
    const pick = (key: "current" | "previous") => {
        const hit = row.windows.find((w) => w._id === key);
        return hit ? { completed: hit.completed, eligible: hit.eligible } : empty;
    };
    const total = row.totals[0];
    return {
        totals: total ? { completed: total.completed, eligible: total.eligible } : empty,
        current: pick("current"),
        previous: pick("previous"),
        daily: row.daily.map((d) => ({ day: d._id, count: d.count })),
        completedFormIds: row.completedFormIds.map((f) => String(f._id)),
    };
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
        .select("contextType eventId formId projectId formAssignmentId evaluatorId round status scheduledAt lockedAt lockedById startedLate createdAt updatedAt")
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

/** ids (string) dos avaliadores, dentre os dados, com avaliação (não descartada) já iniciada/concluída neste vínculo. */
export const findStartedEvaluatorIdsByFormAssignment = async (
    formAssignmentId: string,
    evaluatorIds: string[],
    startedStatuses: EvaluationStatus[],
): Promise<string[]> => {
    if (evaluatorIds.length === 0) return [];
    const ids = await EvaluationModel.distinct("evaluatorId", {
        formAssignmentId: new Types.ObjectId(formAssignmentId),
        evaluatorId: { $in: evaluatorIds.map((id) => new Types.ObjectId(id)) },
        status: { $in: startedStatuses },
        discarded: { $ne: true },
    }).exec();
    return ids.map(String);
};

/** Tira o avaliador do vínculo: apaga só o que não tem trabalho (mesmo critério de `deleteNonStartedEvaluationsByFormAssignments`). */
export const deleteNonStartedEvaluationsByFormAssignmentAndEvaluators = async (
    formAssignmentId: string,
    evaluatorIds: string[],
    startedStatuses: EvaluationStatus[],
) => {
    if (evaluatorIds.length === 0) return 0;
    const result = await EvaluationModel.deleteMany({
        formAssignmentId: new Types.ObjectId(formAssignmentId),
        evaluatorId: { $in: evaluatorIds.map((id) => new Types.ObjectId(id)) },
        $or: [{ status: { $nin: startedStatuses } }, { discarded: true }],
    }).exec();
    return result.deletedCount ?? 0;
};

/**
 * Horário do avaliador mudou no vínculo: o `scheduledAt` da Evaluation é snapshot, então acompanha — mas só nas que
 * ainda não terminaram (a concluída guarda o horário em que de fato valia). Devolve as avaliações atualizadas.
 */
export const updateScheduledAtByFormAssignmentAndEvaluator = async (
    formAssignmentId: string,
    evaluatorId: string,
    scheduledAt: Date | null,
    terminalStatuses: EvaluationStatus[],
) => {
    const filter = {
        formAssignmentId: new Types.ObjectId(formAssignmentId),
        evaluatorId: new Types.ObjectId(evaluatorId),
        status: { $nin: terminalStatuses },
    };
    await EvaluationModel.updateMany(filter, { $set: { scheduledAt } }).exec();
    return EvaluationModel.find(filter).lean().exec();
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
    findProjectIdsWithFeedback,
    countByEvaluatorAndStatusForEvent: countEvaluationsByEvaluatorAndStatusForEvent,
    aggregateStatusByProjectForEvent: aggregateEvaluationStatusByProjectForEvent,
    countDistinctEvaluatorsForEvent,
    aggregateCompletedByProjectForEvaluator,
    findSummariesByEvent: findEvaluationSummariesByEvent,
    findFormAssignmentIdsWithStatuses: findFormAssignmentIdsWithEvaluationStatuses,
    deleteByProjectAndStatuses: deleteEvaluationsByProjectAndStatuses,
    deleteByEventAndStatuses: deleteEvaluationsByEventAndStatuses,
    deleteNonStartedByFormAssignments: deleteNonStartedEvaluationsByFormAssignments,
    findStartedEvaluatorIdsByFormAssignment,
    deleteNonStartedByFormAssignmentAndEvaluators: deleteNonStartedEvaluationsByFormAssignmentAndEvaluators,
    updateScheduledAtByFormAssignmentAndEvaluator,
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
    findNotStartedForFilter,
    aggregateNotStartedByAssignmentForEvent,
    findEventEvaluationsForSummary,
    countCompletedByForms: countCompletedEvaluationsByForms,
    aggregateResponsesSummaryByForms,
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
    hasCompletedOnProject: hasCompletedEvaluationOnProject,
    aggregateRoundsSummaryByFormAssignment,
};
