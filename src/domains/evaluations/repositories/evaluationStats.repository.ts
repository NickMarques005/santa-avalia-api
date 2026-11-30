import { Types } from "mongoose";
import { EvaluationModel } from "../models/evaluation.model";
import { EVALUATOR_KEY_EXPR, MEMBER_EVALUATIONS_FILTER } from "../utils/evaluatorIdentity.helper";
import { EVALUATION_DONE_STATUSES, EvaluationStatus } from "@domains/evaluations/models/evaluation.model.types";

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
            // Só evento: a lista de "Minhas avaliações" é de evento; avaliação de apresentação vive na página da apresentação.
            { $match: { evaluatorId: evaluatorObjectId, contextType: "event" } },
            { $group: { _id: "$status", count: { $sum: 1 } } },
        ]),
        EvaluationModel.countDocuments({
            evaluatorId: evaluatorObjectId,
            contextType: "event",
            status: { $nin: ["completed", "not_evaluated", "no_show"] },
            scheduledAt: { $ne: null, $lt: new Date() },
        }),
    ]);
    return { statusRows: statusRows as { _id: EvaluationStatus; count: number }[], overdueCount };
};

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

/** ids (string) dos projetos do evento com ao menos 1 avaliação concluída, não descartada, com comentário geral. */
export const findProjectIdsWithFeedback = async (eventId: string): Promise<string[]> => {
    const ids = await EvaluationModel.distinct("projectId", {
        eventId: new Types.ObjectId(eventId),
        status: "completed",
        discarded: { $ne: true },
        generalFeedback: { $regex: /\S/ },
    }).exec();
    return ids.map((id) => String(id));
};

/** ids (string) dos avaliadores MEMBROS com ao menos 1 avaliação (não descartada) no evento — destinatários dos avisos de ciclo de vida. */
export const findEvaluatorIdsByEvent = async (eventId: string): Promise<string[]> => {
    const ids = await EvaluationModel.distinct("evaluatorId", {
        eventId: new Types.ObjectId(eventId),
        discarded: { $ne: true },
        ...MEMBER_EVALUATIONS_FILTER,
    }).exec();
    return ids.map((id) => String(id));
};

/**
 * Contagem de avaliações do evento nos status dados, por (avaliador, status) — 1 aggregate pro evento inteiro.
 * Alimenta o "falta pouco" (#10) e o resumo de pendências de encerrar/cancelar. Só MEMBROS: o rascunho de um
 * avaliador externo não é pendência esperada (e ele não recebe notificação in-app).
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
                ...MEMBER_EVALUATIONS_FILTER,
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

/** Avaliadores distintos com ao menos uma avaliação (não descartada) no evento — cada convite externo conta como 1. */
export const countDistinctEvaluatorsForEvent = async (eventId: string): Promise<number> => {
    const rows = await EvaluationModel.aggregate<{ n: number }>([
        { $match: { eventId: new Types.ObjectId(eventId), discarded: { $ne: true } } },
        { $group: { _id: EVALUATOR_KEY_EXPR } },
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

/**
 * Progresso por avaliador no evento (avaliações não descartadas): total e concluídas, agrupado por membro ou convite
 * externo. `externalName` só vem para o externo (o nome do membro vem do User). Alimenta o pós-evento.
 */
export const aggregateEvaluatorProgressForEvent = (eventId: string) =>
    EvaluationModel.aggregate<{ evaluatorId: Types.ObjectId | null; inviteId: Types.ObjectId | null; externalName: string | null; total: number; completed: number; lastSubmittedAt: Date | null }>([
        { $match: { eventId: new Types.ObjectId(eventId), discarded: { $ne: true } } },
        {
            $group: {
                _id: EVALUATOR_KEY_EXPR,
                evaluatorId: { $first: "$evaluatorId" },
                inviteId: { $first: "$external.inviteId" },
                externalName: { $first: "$external.name" },
                total: { $sum: 1 },
                // Realizadas (enviadas + grupo não compareceu) — ver EVALUATION_DONE_STATUSES.
                completed: { $sum: { $cond: [{ $in: ["$status", EVALUATION_DONE_STATUSES] }, 1, 0] } },
                lastSubmittedAt: { $max: "$submittedAt" },
            },
        },
        { $match: { _id: { $ne: null } } },
    ]);

/** Avaliações (não descartadas) de 1 avaliador no evento com a nota que ELE deu — "Sua participação" do pós-evento. */
export const findOwnEvaluationsWithGradeForEvent = (eventId: string, evaluatorId: string) =>
    EvaluationModel.find({
        eventId: new Types.ObjectId(eventId),
        evaluatorId: new Types.ObjectId(evaluatorId),
        discarded: { $ne: true },
    })
        .select("projectId formId status finalGrade finalPercentage")
        .lean()
        .exec();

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
 * Avaliações do evento SEM o conteúdo — nada de `answers`, `generalFeedback` ou `finalGrade`.
 * É a única leitura de avaliação alheia que o live faz: andamento sim, respostas e nota não.
 * Descartadas ficam de fora, salvo `includeDiscarded` (a lista do live as mostra marcadas, com "Restaurar").
 */
export const findEvaluationSummariesByEvent = (
    eventId: string,
    opts: { evaluatorId?: string; statuses?: EvaluationStatus[]; includeDiscarded?: boolean } = {},
) => {
    const query: Record<string, unknown> = { eventId: new Types.ObjectId(eventId) };
    if (!opts.includeDiscarded) query.discarded = { $ne: true };
    if (opts.evaluatorId) query.evaluatorId = new Types.ObjectId(opts.evaluatorId);
    if (opts.statuses?.length) query.status = { $in: opts.statuses };
    return EvaluationModel.find(query)
        .select("contextType eventId formId projectId formAssignmentId evaluatorId external invite status scheduledAt lockedAt lockedById lockReason startedLate discarded timer createdAt updatedAt")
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
 * Progresso de avaliação por evento, em AVALIAÇÕES: `total` = não descartadas, `completed` = `status: "completed"`
 * (mesmo critério de `aggregateResponsesSummaryByForms`). Evento sem avaliações fica fora do mapa.
 */
export const countEvaluationProgressByEventIds = async (
    eventIds: Array<string | Types.ObjectId>,
): Promise<Map<string, { completed: number; total: number }>> => {
    if (eventIds.length === 0) return new Map();
    const rows = await EvaluationModel.aggregate<{ _id: Types.ObjectId; total: number; completed: number }>([
        { $match: { eventId: { $in: eventIds.map((id) => new Types.ObjectId(String(id))) }, discarded: { $ne: true } } },
        {
            $group: {
                _id: "$eventId",
                total: { $sum: 1 },
                completed: { $sum: { $cond: [{ $eq: ["$status", "completed"] }, 1, 0] } },
            },
        },
    ]);
    return new Map(rows.map((row) => [String(row._id), { completed: row.completed, total: row.total }]));
};
