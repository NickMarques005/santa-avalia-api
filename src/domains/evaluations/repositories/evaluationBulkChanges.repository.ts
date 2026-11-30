import { Types } from "mongoose";
import { EvaluationModel } from "../models/evaluation.model";
import { EVALUATION_TERMINAL_STATUSES, EvaluationStatus } from "@domains/evaluations/models/evaluation.model.types";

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

/** Encerramento/cancelamento do evento: tudo que não terminou vira "não avaliada". */
export const finalizeOpenEvaluationsForEvent = (eventId: string) =>
    EvaluationModel.updateMany({ eventId, status: { $nin: EVALUATION_TERMINAL_STATUSES } }, { $set: { status: "not_evaluated" } }).exec();

/** "Não compareceu" em lote: só as que ainda não terminaram. */
export const markEvaluationsNoShow = (ids: string[], by: Types.ObjectId | null, at: Date) =>
    EvaluationModel.updateMany(
        { _id: { $in: ids }, status: { $nin: EVALUATION_TERMINAL_STATUSES } },
        { $set: { status: "no_show" as EvaluationStatus, noShowById: by, noShowAt: at } },
    ).exec();

/** Ids das avaliações do evento que têm anexos (para limpar o storage antes de apagar). */
export const findEvaluationIdsWithAttachmentsByEvent = (eventId: Types.ObjectId) =>
    EvaluationModel.find({ eventId, "attachments.0": { $exists: true } }).select("_id").lean().exec();

export const deleteEvaluationsByEvent = (eventId: Types.ObjectId) => EvaluationModel.deleteMany({ eventId }).exec();
