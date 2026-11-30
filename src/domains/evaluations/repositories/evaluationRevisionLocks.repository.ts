import { Types } from "mongoose";
import { EvaluationModel } from "../models/evaluation.model";
import { FormModel } from "@domains/forms/models/form.model";
import { EvaluationGradeSource, EvaluationStatus, IEvaluation } from "@domains/evaluations/models/evaluation.model.types";
import { stopRunningTimersWhere } from "./evaluation.shared.repository";

/**
 * Avaliação criada enquanto a revisão do form pausa as respostas já nasce na pausa (`lockReason: "form_revision"`) —
 * senão o avaliador responderia a versão antiga. Fonte única para todo ponto de criação (vínculo, claim, convite externo).
 */
type PausablePayload = { formId?: unknown; status?: string; lockedAt?: Date | null };
export const withFormRevisionPause = async <T extends PausablePayload>(payloads: T[]): Promise<T[]> => {
    const isPausable = (p: T) => !p.lockedAt && !!p.formId && (!p.status || (REVISION_PAUSABLE_STATUSES as string[]).includes(p.status));
    const formIds = [...new Set(payloads.filter(isPausable).map((p) => String(p.formId)))];
    if (formIds.length === 0) return payloads;
    const paused = await FormModel.find({ _id: { $in: formIds }, "revisionState.pauseResponses": true })
        .select("_id revisionState.startedById")
        .lean()
        .exec();
    if (paused.length === 0) return payloads;
    const startedBy = new Map(paused.map((form) => [String(form._id), form.revisionState?.startedById ?? null]));
    const now = new Date();
    return payloads.map((p) =>
        isPausable(p) && startedBy.has(String(p.formId))
            ? { ...p, lockedAt: now, lockedById: startedBy.get(String(p.formId)) ?? null, lockReason: "form_revision" as const }
            : p,
    );
};

/** Avaliação que voltou a ficar aberta (desbloqueio manual/reabertura) com a revisão ainda pausando: a pausa continua. */
export const relockIfFormRevisionPaused = async (evaluation: { _id: unknown; formId?: unknown; status?: string; lockedAt?: Date | null }) => {
    const [paused] = await withFormRevisionPause([{ formId: evaluation.formId, status: evaluation.status, lockedAt: evaluation.lockedAt ?? null }]);
    if (!paused.lockedAt) return null;
    const { lockedById, lockReason } = paused as typeof paused & Pick<IEvaluation, "lockedById" | "lockReason">;
    return EvaluationModel.findOneAndUpdate(
        { _id: evaluation._id, lockedAt: null },
        { $set: { lockedAt: paused.lockedAt, lockedById, lockReason } },
        { new: true },
    );
};

// ─── Revisão do formulário ─────────────────────────────────────────────────────

const REVISION_PAUSABLE_STATUSES: EvaluationStatus[] = ["scheduled", "available", "in_progress"];

/**
 * Pausa da revisão: bloqueia as avaliações ainda abertas do form que NÃO estão bloqueadas (um bloqueio manual fica
 * como está e não é liberado pela revisão). Devolve os ids bloqueados agora.
 */
export const lockOpenEvaluationsForFormRevision = async (formId: string, lockedById: Types.ObjectId | null): Promise<string[]> => {
    const query = {
        formId: new Types.ObjectId(formId),
        status: { $in: REVISION_PAUSABLE_STATUSES },
        lockedAt: null,
        discarded: { $ne: true },
    };
    const ids = (await EvaluationModel.find(query).select("_id").lean().exec()).map((doc) => doc._id);
    if (ids.length === 0) return [];
    await EvaluationModel.updateMany(
        { _id: { $in: ids }, lockedAt: null },
        { $set: { lockedAt: new Date(), lockedById, lockReason: "form_revision" } },
    );
    await stopRunningTimersWhere({ _id: { $in: ids } }); // bloqueada não conta tempo
    return ids.map(String);
};

/** Avaliações abertas (pausáveis) do form e quantas delas já estão bloqueadas por outro motivo — aviso ao abrir a revisão. */
export const countPausableEvaluationsForForm = async (formId: string): Promise<{ open: number; alreadyLocked: number }> => {
    const [row] = await EvaluationModel.aggregate<{ open: number; alreadyLocked: number }>([
        { $match: { formId: new Types.ObjectId(formId), status: { $in: REVISION_PAUSABLE_STATUSES }, discarded: { $ne: true } } },
        {
            $group: {
                _id: null,
                open: { $sum: 1 },
                alreadyLocked: { $sum: { $cond: [{ $eq: [{ $ifNull: ["$lockedAt", null] }, null] }, 0, 1] } },
            },
        },
    ]).exec();
    return { open: row?.open ?? 0, alreadyLocked: row?.alreadyLocked ?? 0 };
};

/** Libera SÓ a pausa da revisão (`lockReason: "form_revision"`). Devolve os ids liberados. */
export const unlockFormRevisionLocks = async (formId: string): Promise<string[]> => {
    const query = { formId: new Types.ObjectId(formId), lockReason: "form_revision" };
    const ids = (await EvaluationModel.find(query).select("_id").lean().exec()).map((doc) => doc._id);
    if (ids.length === 0) return [];
    await EvaluationModel.updateMany(
        { _id: { $in: ids }, lockReason: "form_revision" },
        { $set: { lockedAt: null, lockedById: null, lockReason: null } },
    );
    return ids.map(String);
};

// ─── Projeto retirado do evento em andamento ──────────────────────────────────────

/**
 * Bloqueia as avaliações `in_progress` do projeto retirado. Um bloqueio manual fica como está; a pausa da revisão é
 * substituída (publicar a revisão não pode liberar avaliação de projeto retirado). Devolve os ids bloqueados agora.
 */
export const lockStartedEvaluationsForProjectWithdrawal = async (projectId: string, lockedById: Types.ObjectId | null): Promise<string[]> => {
    const query = {
        projectId: new Types.ObjectId(projectId),
        status: "in_progress" as EvaluationStatus,
        discarded: { $ne: true },
        lockReason: { $ne: "manual" },
    };
    const ids = (await EvaluationModel.find(query).select("_id").lean().exec()).map((doc) => doc._id);
    if (ids.length === 0) return [];
    await EvaluationModel.updateMany({ _id: { $in: ids } }, { $set: { lockedAt: new Date(), lockedById, lockReason: "project_unpublished" } });
    await stopRunningTimersWhere({ _id: { $in: ids } }); // bloqueada não conta tempo
    return ids.map(String);
};

/** Libera SÓ o bloqueio da retirada (`lockReason: "project_unpublished"`). Devolve os ids liberados. */
export const unlockProjectWithdrawalLocks = async (projectId: string): Promise<string[]> => {
    const query = { projectId: new Types.ObjectId(projectId), lockReason: "project_unpublished" };
    const ids = (await EvaluationModel.find(query).select("_id").lean().exec()).map((doc) => doc._id);
    if (ids.length === 0) return [];
    await EvaluationModel.updateMany(
        { _id: { $in: ids }, lockReason: "project_unpublished" },
        { $set: { lockedAt: null, lockedById: null, lockReason: null } },
    );
    return ids.map(String);
};

/** Tudo o que a revisão precisa das avaliações do form: uso das respostas (bloqueios) e dados para renotar. */
export const findEvaluationsForFormRevision = (formId: string) =>
    EvaluationModel.find({ formId: new Types.ObjectId(formId) })
        .select("_id eventId projectId evaluatorId external invite status answers discarded finalPercentage notApplicableQuestionIds")
        .lean()
        .exec();

/** Marca questões como "não aplicáveis" nas avaliações dadas (inócuo antes da revisão ir ao ar: o cálculo ignora ids desconhecidos). */
export const addNotApplicableQuestions = (evaluationIds: string[], questionIds: string[]) =>
    evaluationIds.length === 0 || questionIds.length === 0
        ? Promise.resolve()
        : EvaluationModel.updateMany(
              { _id: { $in: evaluationIds.map((id) => new Types.ObjectId(id)) } },
              { $addToSet: { notApplicableQuestionIds: { $each: questionIds } } },
          ).then(() => undefined);

/** Grava a nota renotada de cada avaliação enviada (uma operação por avaliação, num único bulkWrite). */
export const setRescoredGrades = (
    rows: { id: string; finalGrade: number | null; finalPercentage: number | null; gradeSource: EvaluationGradeSource | null }[],
) =>
    rows.length === 0
        ? Promise.resolve()
        : EvaluationModel.bulkWrite(
              rows.map(({ id, ...grade }) => ({
                  updateOne: { filter: { _id: new Types.ObjectId(id), status: "completed" }, update: { $set: grade } },
              })),
              { ordered: false },
          ).then(() => undefined);
