import { Types } from "mongoose";
import { EvaluationModel } from "../models/evaluation.model";
import { EvaluationContextType, EvaluationGradeSource, EvaluationStatus, IEvaluationAnswer } from "@domains/evaluations/models/evaluation.model.types";
import { NewEvaluationPayload, stopRunningTimersWhere } from "./evaluation.shared.repository";
import { withFormRevisionPause } from "./evaluationRevisionLocks.repository";

/** Grava uma avaliação já preparada por quem chama (pausa de revisão do form já aplicada via withFormRevisionPause). */
export const insertPreparedEvaluation = (payload: Parameters<typeof EvaluationModel.create>[0]) => EvaluationModel.create(payload);

export const createEvaluation = async (payload: NewEvaluationPayload) =>
    EvaluationModel.create((await withFormRevisionPause([payload]))[0]);

/**
 * Bulk-create usado pelo gatilho `event-start` e pela publicação de projeto —
 * `ordered: false` para que 1 duplicata (índice único formAssignmentId+evaluatorId,
 * ex: reentrância do worker) não aborte o restante do lote.
 */
export const createManyEvaluations = async (
    payloads: NewEvaluationPayload[],
) => {
    if (payloads.length === 0) return [];
    try {
        return await EvaluationModel.insertMany(await withFormRevisionPause(payloads), { ordered: false });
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
    /** Busca por texto já resolvida pelo service: projeto OU avaliador (conta) com nome parecido, ou nome do externo. */
    search?: { projectIds: Types.ObjectId[]; evaluatorIds: Types.ObjectId[]; externalName: RegExp | null };
    page: number;
    limit: number;
}

/** Filtros de escopo (tudo menos status/paginação) — compartilhado pela listagem e pela resolução do filtro derivado. */
export type EvaluationScopeFilter = Pick<
    FindEvaluationsPagedOpts,
    "eventId" | "presentationId" | "evaluatorId" | "projectId" | "formAssignmentId" | "contextType"
>;

const buildScopeQuery = (opts: EvaluationScopeFilter): Record<string, unknown> => {
    const query: Record<string, unknown> = {};
    if (opts.eventId) query.eventId = opts.eventId;
    if (opts.presentationId) query.presentationId = opts.presentationId;
    if (opts.evaluatorId) query.evaluatorId = opts.evaluatorId;
    if (opts.projectId) query.projectId = opts.projectId;
    if (opts.formAssignmentId) query.formAssignmentId = opts.formAssignmentId;
    if (opts.contextType) query.contextType = opts.contextType;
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
    if (opts.search) {
        const { projectIds, evaluatorIds, externalName } = opts.search;
        query.$and = [
            {
                $or: [
                    { projectId: { $in: projectIds } },
                    { evaluatorId: { $in: evaluatorIds } },
                    ...(externalName ? [{ "external.name": externalName }] : []),
                ],
            },
        ];
    }

    const skip = (opts.page - 1) * opts.limit;
    const [items, total] = await Promise.all([
        EvaluationModel.find(query).sort({ createdAt: -1 }).skip(skip).limit(opts.limit).lean().exec(),
        EvaluationModel.countDocuments(query).exec(),
    ]);
    return { items, total, page: opts.page, limit: opts.limit, totalPages: Math.ceil(total / opts.limit) };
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
        /** `Form.revision` vigente neste envio. */
        formRevision?: number;
    },
) =>
    EvaluationModel.findByIdAndUpdate(
        id,
        // Novo envio responde o form inteiro: nada mais fica "não aplicável" (questões vindas de revisão).
        { $set: { ...updates, status: "completed" as EvaluationStatus, submittedAt: new Date(), notApplicableQuestionIds: [] } },
        { new: true },
    );

export const setEvaluationNoShow = (id: string, noShowById: Types.ObjectId | null = null) =>
    EvaluationModel.findByIdAndUpdate(
        id,
        { $set: { status: "no_show" as EvaluationStatus, noShowById, noShowAt: new Date() } },
        { new: true },
    );

export const lockEvaluation = async (id: string, lockedById: Types.ObjectId | null) => {
    await stopRunningTimersWhere({ _id: new Types.ObjectId(id) }); // bloqueada não conta tempo
    return EvaluationModel.findByIdAndUpdate(id, { $set: { lockedAt: new Date(), lockedById, lockReason: "manual" } }, { new: true });
};

/** Descarta da consolidação (decisão do organizador). O motivo é interno — nunca vai ao avaliador. */
export const discardEvaluation = (id: string, discardedById: Types.ObjectId | null, reason?: string) =>
    EvaluationModel.findByIdAndUpdate(
        id,
        { $set: { discarded: true, discardedAt: new Date(), discardedById, discardReason: reason?.trim() || null } },
        { new: true },
    );

/** Esconde/mostra o comentário geral na página pública do projeto. */
export const setPublicFeedbackHidden = (id: string, hidden: boolean) =>
    EvaluationModel.findByIdAndUpdate(id, { $set: { publicFeedbackHiddenAt: hidden ? new Date() : null } }, { new: true });

export const restoreDiscardedEvaluation = (id: string) =>
    EvaluationModel.findByIdAndUpdate(
        id,
        { $set: { discarded: false, discardedAt: null, discardedById: null, discardReason: null } },
        { new: true },
    );

/**
 * Remove o bloqueio manual. Com `reopenTo` a avaliação também é REABERTA: o status volta para `reopenTo` e a nota
 * (`finalGrade/finalPercentage/gradeSource`) é limpa — o envio anterior deixa de valer até um novo envio. As respostas
 * ficam. Reabrir uma ENVIADA (`in_progress`) registra `reopenedAt`/`reopenReason` (aviso ao avaliador).
 */
export const unlockEvaluation = (id: string, reopenTo?: EvaluationStatus, reopenReason?: string) =>
    EvaluationModel.findByIdAndUpdate(
        id,
        {
            $set: {
                lockedAt: null,
                lockedById: null,
                lockReason: null,
                ...(reopenTo
                    ? { status: reopenTo, submittedAt: null, finalGrade: null, finalPercentage: null, gradeSource: null, noShowById: null, noShowAt: null }
                    : {}),
                ...(reopenTo === "in_progress" ? { reopenedAt: new Date(), reopenReason: reopenReason?.trim() || null } : {}),
            },
        },
        { new: true },
    );

export const findEvaluationsByIds = (ids: string[]) =>
    ids.length === 0 ? Promise.resolve([]) : EvaluationModel.find({ _id: { $in: ids.map((id) => new Types.ObjectId(id)) } }).lean().exec();

/** Só quem/status/descarte das avaliações do vínculo (sem respostas) — alimenta o `hasCompleted` do bundle do detalhe. */
export const findEvaluationStatusesByFormAssignment = (formAssignmentId: string) =>
    EvaluationModel.find({ formAssignmentId: new Types.ObjectId(formAssignmentId) })
        .select("evaluatorId external invite status discarded")
        .lean()
        .exec();

/** O avaliador já ENVIOU alguma avaliação deste projeto no evento (base de "ver o resultado do projeto que avaliei"). */
export const hasCompletedEvaluationOnProject = async (eventId: string, projectId: string, evaluatorId: string): Promise<boolean> =>
    !!(await EvaluationModel.exists({
        eventId: new Types.ObjectId(eventId),
        projectId: new Types.ObjectId(projectId),
        evaluatorId: new Types.ObjectId(evaluatorId),
        status: "completed",
    }));

/**
 * Busca global: avaliações (não descartadas) dos projetos que bateram com o termo, só as do próprio avaliador
 * ou as de eventos que ele gerencia (`canManageEvaluations`, resolvido por quem chama).
 */
export const findEvaluationsForSearch = async (opts: {
    projectIds: string[];
    evaluatorId: string;
    managedEventIds: string[];
    limit: number;
}) => {
    if (opts.projectIds.length === 0) return [];
    const access: Record<string, unknown>[] = [{ evaluatorId: new Types.ObjectId(opts.evaluatorId) }];
    if (opts.managedEventIds.length > 0) {
        access.push({ eventId: { $in: opts.managedEventIds.map((id) => new Types.ObjectId(id)) } });
    }
    return EvaluationModel.find({
        projectId: { $in: opts.projectIds.map((id) => new Types.ObjectId(id)) },
        discarded: { $ne: true },
        $or: access,
    })
        .sort({ scheduledAt: -1, _id: -1 })
        .limit(opts.limit)
        .select("projectId eventId evaluatorId")
        .lean()
        .exec();
};

export const pullEvaluationAttachments = (id: string, attachmentIds: string[]) =>
    EvaluationModel.updateOne({ _id: id }, { $pull: { attachments: { id: { $in: attachmentIds } } } }).exec();

/** Status das avaliações de evento de um projeto (decide se ainda dá para marcar "não compareceu"). */
export const findEventEvaluationStatusesByProject = (eventId: string, projectId: string) =>
    EvaluationModel.find({ eventId, projectId, contextType: "event" }).select("status").lean().exec();
