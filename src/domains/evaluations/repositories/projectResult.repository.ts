import { EVENT_FINISHED_STATUSES } from "@app-types/features/event/event.structure.types";
import { EXTERNAL_KEY_PREFIX } from "../utils/evaluatorIdentity.helper";
import { ExternalEvaluatorInviteModel } from "@domains/externalEvaluators/models/externalEvaluatorInvite.model";
import { Types } from "mongoose";
import { EvaluationModel } from "../models/evaluation.model";
import { ProjectResultModel } from "../models/projectResult.model";
import { AcademicEventModel } from "@domains/events/models/event.model";
import { FormAssignmentModel } from "@domains/formAssignments/models/formAssignment.model";
import { FormModel } from "@domains/forms/models/form.model";
import { resolveEventDisplayMaxScore } from "../utils/consolidation/consolidation.helper";
import { resolveGradeMode, resolveMaxScore } from "../utils/scoring/gradeMode.helper";
import { ProjectModel } from "@domains/projects/models/project.model";
import { UserModel } from "@domains/users/models/user.model";
import type { IProjectResult } from "@domains/evaluations/models/projectResult.model.types";

/**
 * Consultas da consolidação. Arquivo próprio — como `evaluationReminders.repository.ts` — porque lê várias
 * collections para montar o resultado e não é CRUD de avaliação.
 */

const oid = (id: string) => new Types.ObjectId(id);

/** Campos que o motor consome de cada avaliação concluída (sem respostas). */
export interface CompletedEvaluationRow {
    _id: Types.ObjectId;
    formAssignmentId: Types.ObjectId;
    /** `null` = avaliador externo (`external`). */
    evaluatorId: Types.ObjectId | null;
    external?: { inviteId: Types.ObjectId; name: string } | null;
    finalGrade?: number | null;
    finalPercentage?: number | null;
    discarded?: boolean;
    discardReason?: string | null;
    discardedAt?: Date | null;
    generalFeedback?: string | null;
    publicFeedbackHiddenAt?: Date | null;
    updatedAt?: Date;
    submittedAt?: Date | null;
}

/** Avaliações CONCLUÍDAS (descartadas incluídas) dos vínculos — o motor filtra o que entra na média. */
export const findCompletedEvaluationsByAssignments = async (formAssignmentIds: string[]): Promise<CompletedEvaluationRow[]> => {
    if (formAssignmentIds.length === 0) return [];
    return (await EvaluationModel.find({ formAssignmentId: { $in: formAssignmentIds.map(oid) }, status: "completed" })
        .select("formAssignmentId evaluatorId external invite finalGrade finalPercentage discarded discardReason discardedAt generalFeedback publicFeedbackHiddenAt submittedAt updatedAt")
        .lean()
        .exec()) as unknown as CompletedEvaluationRow[];
};

/** Projetos do evento com ao menos 1 avaliação concluída — para criar o resultado que "nunca foi marcado" (autocura). */
export const findProjectIdsWithCompletedEvaluations = async (eventId: string): Promise<string[]> => {
    const ids = await EvaluationModel.distinct("projectId", { eventId: oid(eventId), status: "completed" }).exec();
    return ids.map(String);
};

/** Projetos com ao menos 1 avaliação VÁLIDA (concluída, com nota, não descartada) — os que entram no ranking. */
export const findProjectIdsWithGradedEvaluations = async (eventId: string): Promise<string[]> => {
    const ids = await EvaluationModel.distinct("projectId", {
        eventId: oid(eventId),
        status: "completed",
        discarded: { $ne: true },
        finalPercentage: { $ne: null },
    }).exec();
    return ids.map(String);
};

export interface ConsolidationEventRow {
    id: string;
    status: string;
    method: "simpleMean" | "weightedMean";
    outlierThresholdPoints: number | null;
    /** Quando os resultados foram congelados no encerramento; `null` = ainda não. */
    rankFrozenAt: Date | null;
    /** Resultados publicados pelo organizador; ausente/`null` = não. */
    resultsPublishedAt?: Date | null;
    /** Escala da nota final de TODOS os projetos do evento (`resolveEventDisplayMaxScore`). */
    displayMaxScore: number;
}

/** Escalas dos formulários com nota (calculada ou manual) vinculados ao evento. */
const findEventFormMaxScores = async (eventId: Types.ObjectId): Promise<number[]> => {
    const formIds = await FormAssignmentModel.distinct("formId", { eventId }).exec();
    if (formIds.length === 0) return [];
    const forms = (await FormModel.find({ _id: { $in: formIds } }).select("settings.evaluation scoring.maxScore").lean().exec()) as unknown as FormRow[];
    return forms
        .filter((form) => resolveGradeMode(form.settings as Parameters<typeof resolveGradeMode>[0]) !== "none")
        .map((form) => resolveMaxScore(form as Parameters<typeof resolveMaxScore>[0]));
};

export const findEventForConsolidation = async (eventId: string): Promise<ConsolidationEventRow | null> => {
    const event = await AcademicEventModel.findById(eventId).select("status settings.evaluation lifecycle.rankFrozenAt lifecycle.resultsPublishedAt").lean().exec();
    if (!event) return null;
    const evaluation = (event as { settings?: { evaluation?: { consolidationMethod?: string; outlierThresholdPoints?: number } } }).settings?.evaluation;
    const lifecycle = (event as { lifecycle?: { rankFrozenAt?: Date | null; resultsPublishedAt?: Date | null } }).lifecycle;
    const frozenAt = lifecycle?.rankFrozenAt;
    const publishedAt = lifecycle?.resultsPublishedAt;
    const configured = (evaluation as { resultMaxScore?: unknown } | undefined)?.resultMaxScore;
    const displayMaxScore = resolveEventDisplayMaxScore(configured, configured === 10 || configured === 100 ? [] : await findEventFormMaxScores(event._id as Types.ObjectId));
    return {
        id: String(event._id),
        status: String((event as { status?: string }).status ?? ""),
        method: evaluation?.consolidationMethod === "weightedMean" ? "weightedMean" : "simpleMean",
        outlierThresholdPoints: typeof evaluation?.outlierThresholdPoints === "number" ? evaluation.outlierThresholdPoints : null,
        rankFrozenAt: frozenAt ? new Date(frozenAt) : null,
        resultsPublishedAt: publishedAt ? new Date(publishedAt) : null,
        displayMaxScore,
    };
};

export interface AssignmentRow {
    _id: Types.ObjectId;
    formId: Types.ObjectId;
    projectId: Types.ObjectId;
    relativeWeight?: number | null;
    gradedEvaluators?: { userId: Types.ObjectId; consolidationWeight?: number | null }[];
}

export const findAssignmentsByProject = async (eventId: string, projectId: string): Promise<AssignmentRow[]> =>
    (await FormAssignmentModel.find({ eventId: oid(eventId), projectId: oid(projectId) })
        .select("formId projectId relativeWeight gradedEvaluators")
        .lean()
        .exec()) as unknown as AssignmentRow[];

export const findAssignmentById = async (formAssignmentId: string): Promise<(AssignmentRow & { eventId: Types.ObjectId }) | null> =>
    (await FormAssignmentModel.findById(formAssignmentId).select("eventId formId projectId relativeWeight gradedEvaluators").lean().exec()) as unknown as
        | (AssignmentRow & { eventId: Types.ObjectId })
        | null;

export interface FormRow {
    _id: Types.ObjectId;
    title?: string;
    settings?: unknown;
    scoring?: { maxScore?: number | null } | null;
}

export const findFormsForConsolidation = async (formIds: string[]): Promise<FormRow[]> => {
    if (formIds.length === 0) return [];
    return (await FormModel.find({ _id: { $in: formIds.map(oid) } })
        .select("title settings.evaluation scoring.maxScore")
        .lean()
        .exec()) as unknown as FormRow[];
};

/**
 * Nome por chave de avaliador (`evaluatorKeyOf`): id do User, ou `external:<inviteId>` — o externo sai como
 * "Nome (externo)". Chave de externo nunca vai para o `UserModel` (não é ObjectId de User).
 */
export const findEvaluatorNames = async (evaluatorKeys: string[]): Promise<Map<string, string>> => {
    const userIds = evaluatorKeys.filter((key) => key && !key.startsWith(EXTERNAL_KEY_PREFIX));
    const inviteIds = evaluatorKeys.filter((key) => key.startsWith(EXTERNAL_KEY_PREFIX)).map((key) => key.slice(EXTERNAL_KEY_PREFIX.length));
    const [users, invites] = await Promise.all([
        userIds.length ? UserModel.find({ _id: { $in: userIds.map(oid) } }).select("name").lean().exec() : Promise.resolve([]),
        inviteIds.length ? ExternalEvaluatorInviteModel.find({ _id: { $in: inviteIds.map(oid) } }).select("name").lean().exec() : Promise.resolve([]),
    ]);
    return new Map([
        ...users.map((user): [string, string] => [String(user._id), (user as { name?: string }).name ?? ""]),
        ...invites.map((invite): [string, string] => [`${EXTERNAL_KEY_PREFIX}${String(invite._id)}`, `${invite.name} (externo)`]),
    ]);
};

/**
 * Filtro do universo do ranking/relatórios: projeto não excluído nem arquivado que está publicado OU foi retirado do
 * evento em andamento (emergência) com ao menos 1 avaliação válida — o trabalho concluído segue contando até o
 * projeto ser arquivado. Fonte única: não repetir `isPublished: true` nas consultas.
 */
export const buildRankableProjectsQuery = async (eventId: string) => {
    const withGrades = await findProjectIdsWithGradedEvaluations(eventId);
    return {
        eventId: oid(eventId),
        isDeleted: { $ne: true },
        isArchived: { $ne: true },
        $or: [{ isPublished: true }, { _id: { $in: withGrades.map(oid) } }],
    };
};

/** Projetos que entram no ranking — ver `buildRankableProjectsQuery`. */
export const findRankableProjects = async (eventId: string): Promise<{ id: string; name: string; image: string | null }[]> => {
    const projects = await ProjectModel.find(await buildRankableProjectsQuery(eventId))
        .select("name image.url")
        .lean()
        .exec();
    return projects.map((project) => ({
        id: String(project._id),
        name: project.name,
        image: (project as { image?: { url?: string } | null }).image?.url ?? null,
    }));
};

export const findProjectInEvent = async (eventId: string, projectId: string): Promise<{ name: string } | null> => {
    const project = await ProjectModel.findOne({ _id: oid(projectId), eventId: oid(eventId), isDeleted: { $ne: true } })
        .select("name")
        .lean()
        .exec();
    return project ? { name: project.name } : null;
};

// ---------------------------------------------------------------- Project_Results (cache)

export type ProjectResultRow = IProjectResult & { _id: Types.ObjectId };

export const findProjectResult = async (eventId: string, projectId: string): Promise<ProjectResultRow | null> =>
    (await ProjectResultModel.findOne({ eventId: oid(eventId), projectId: oid(projectId) }).lean().exec()) as unknown as ProjectResultRow | null;

export const findProjectResultsByEvent = async (eventId: string): Promise<ProjectResultRow[]> =>
    (await ProjectResultModel.find({ eventId: oid(eventId) }).lean().exec()) as unknown as ProjectResultRow[];

/**
 * Marca o resultado do projeto como defasado (upsert: o resultado pode nem existir ainda). `staleAt` guarda o ÚLTIMO
 * momento de mudança — a varredura só recalcula quando ele envelhece (debounce de rajada de envios).
 */
export const markProjectResultStale = async (eventId: string, projectId: string, at: Date): Promise<void> => {
    await ProjectResultModel.updateOne(
        { eventId: oid(eventId), projectId: oid(projectId) },
        { $set: { staleAt: at }, $setOnInsert: { finalPercentage: null, displayScore: null, perFormScores: [], evaluationsCount: 0, computedAt: null } },
        { upsert: true },
    ).exec();
};

export interface StaleResultRef {
    eventId: string;
    projectId: string;
    staleAt: Date;
}

export const findStaleResultRefs = async (olderThan: Date, limit: number): Promise<StaleResultRef[]> => {
    const rows = await ProjectResultModel.find({ staleAt: { $lte: olderThan } })
        .sort({ staleAt: 1 })
        .limit(limit)
        .select("eventId projectId staleAt")
        .lean()
        .exec();
    return rows.map((row) => ({ eventId: String(row.eventId), projectId: String(row.projectId), staleAt: row.staleAt as Date }));
};

export const findStaleResultRefsByEvent = async (eventId: string): Promise<StaleResultRef[]> => {
    const rows = await ProjectResultModel.find({ eventId: oid(eventId), staleAt: { $type: "date" } })
        .select("eventId projectId staleAt")
        .lean()
        .exec();
    return rows.map((row) => ({ eventId: String(row.eventId), projectId: String(row.projectId), staleAt: row.staleAt as Date }));
};

/** Marca como defasados os resultados do evento gravados numa escala diferente de `displayMaxScore`. */
export const markOtherScaleResultsStale = async (eventId: string, displayMaxScore: number, at: Date): Promise<number> => {
    const result = await ProjectResultModel.updateMany(
        { eventId: oid(eventId), displayMaxScore: { $ne: displayMaxScore } },
        { $set: { staleAt: at } },
    ).exec();
    return result.modifiedCount;
};

export type ProjectResultPayload = Omit<IProjectResult, "eventId" | "projectId" | "staleAt">;

/**
 * Grava o resultado recalculado. O `staleAt` só é limpo se continua igual ao que a leitura viu (`expectedStaleAt`):
 * uma mudança que chegou DURANTE o cálculo mantém o resultado defasado para a próxima passada.
 */
export const saveProjectResult = async (
    eventId: string,
    projectId: string,
    payload: ProjectResultPayload,
    expectedStaleAt: Date | null,
): Promise<void> => {
    const filter = { eventId: oid(eventId), projectId: oid(projectId) };
    await ProjectResultModel.updateOne(filter, { $set: payload }, { upsert: true }).exec();
    if (expectedStaleAt) await ProjectResultModel.updateOne({ ...filter, staleAt: expectedStaleAt }, { $set: { staleAt: null } }).exec();
};

/** Nota do projeto (`displayScore`) desnormalizada para ordenar/relatar sem juntar com `project_results`. */
export const setProjectTotalGrade = async (projectId: string, totalGrade: number | null, at: Date): Promise<void> => {
    await ProjectModel.updateOne({ _id: oid(projectId) }, { $set: { totalGrade, totalGradeUpdatedAt: at } }).exec();
};

/**
 * Snapshot do encerramento: a nota de cada projeto naquele instante vira `closing*` e o contador de revisões
 * zera. Update por pipeline — copia o valor JÁ gravado, sem ler/escrever linha a linha. Idempotente.
 */
export const snapshotClosingResults = async (eventId: string): Promise<void> => {
    await ProjectResultModel.updateMany({ eventId: oid(eventId) }, [
        { $set: { closingPercentage: "$finalPercentage", closingDisplayScore: "$displayScore", revisedAt: null, revision: 0 } },
    ]).exec();
};

/**
 * Marca o evento como congelado (set-once). Só vale com o evento já encerrado (`closed`/`completed`) e ainda sem marcador — o primeiro
 * que chega vence; `null` = outro executor já congelou (ou o evento não está encerrado).
 */
export const claimRankFreeze = async (eventId: string, now: Date): Promise<boolean> => {
    const claimed = await AcademicEventModel.findOneAndUpdate(
        { _id: oid(eventId), status: { $in: EVENT_FINISHED_STATUSES }, "lifecycle.rankFrozenAt": null },
        { $set: { "lifecycle.rankFrozenAt": now } },
        { new: true },
    ).exec();
    return !!claimed;
};

export const deleteProjectResultsByEvent = (eventId: Types.ObjectId) => ProjectResultModel.deleteMany({ eventId }).exec();

export const ProjectResultRepository = {
    findCompletedEvaluationsByAssignments,
    findProjectIdsWithCompletedEvaluations,
    findProjectIdsWithGradedEvaluations,
    findEventForConsolidation,
    findAssignmentsByProject,
    findAssignmentById,
    findFormsForConsolidation,
    findEvaluatorNames,
    findRankableProjects,
    buildRankableProjectsQuery,
    findProjectInEvent,
    findProjectResult,
    findProjectResultsByEvent,
    markProjectResultStale,
    findStaleResultRefs,
    findStaleResultRefsByEvent,
    markOtherScaleResultsStale,
    saveProjectResult,
    setProjectTotalGrade,
    snapshotClosingResults,
    claimRankFreeze,
};
