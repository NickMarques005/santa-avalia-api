import { Types } from "mongoose";
import { EvaluationModel } from "../models/evaluation.model";
import {
    EvaluationContextType,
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
    if (opts.status) query.status = opts.status;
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

export const submitEvaluation = (
    id: string,
    updates: { answers: IEvaluationAnswer[]; generalFeedback?: string; finalGrade: number },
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

export const unlockEvaluation = (id: string) =>
    EvaluationModel.findByIdAndUpdate(id, { $set: { lockedAt: null, lockedById: null } }, { new: true });

export const findEvaluationsByFormAssignmentAndRound = (formAssignmentId: string, round: number) =>
    EvaluationModel.find({ formAssignmentId, round }).lean();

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

export const EvaluationsRepository = {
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
    findEvaluationsByFormAssignmentAndRound,
    countNonTerminalByFormAssignmentAndRound,
    findLatestRoundByFormAssignment,
    aggregateRoundsSummaryByFormAssignment,
};
