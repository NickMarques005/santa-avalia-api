import { Types } from "mongoose";
import { ProjectResultModel } from "@domains/evaluations/models/projectResult.model";
import { EvaluationModel } from "@domains/evaluations/models/evaluation.model";
import { ProjectModel } from "@domains/projects/models/project.model";
import type { PublicEvaluationSource, PublicRankingSource } from "../helpers/publicResults.helper";

/**
 * Leituras de RESULTADOS da área pública (Fase 6). Whitelist de campos: só o que o DTO público precisa — respostas
 * (`answers`), motivo de descarte, ids de quem descartou e dados de contato nunca saem do banco.
 * Quem chama já conferiu `isResultsPublic(evento)`; aqui só lê o resultado FINAL (`status: "final"`).
 */

/** Teto defensivo de avaliações devolvidas por projeto. */
export const PUBLIC_EVALUATIONS_CAP = 200;

export interface PublicResultRow extends PublicRankingSource {
  eventId: Types.ObjectId;
}

type RawResult = {
  projectId: Types.ObjectId;
  eventId: Types.ObjectId;
  finalPercentage?: number | null;
  displayScore?: number | null;
  displayMaxScore?: number | null;
  evaluationsCount?: number | null;
};

const RESULT_SELECT = "projectId eventId finalPercentage displayScore displayMaxScore evaluationsCount";
const DEFAULT_MAX_SCORE = 10;

const toRow = (raw: RawResult): PublicResultRow => ({
  projectId: String(raw.projectId),
  eventId: raw.eventId,
  finalPercentage: typeof raw.finalPercentage === "number" ? raw.finalPercentage : null,
  displayScore: typeof raw.displayScore === "number" ? raw.displayScore : null,
  displayMaxScore: typeof raw.displayMaxScore === "number" ? raw.displayMaxScore : DEFAULT_MAX_SCORE,
  evaluationsCount: raw.evaluationsCount ?? 0,
});

export const findPublicResultsByProjects = async (projectIds: Types.ObjectId[]): Promise<PublicResultRow[]> => {
  if (projectIds.length === 0) return [];
  const rows = await ProjectResultModel.find({ projectId: { $in: projectIds }, status: "final" }).select(RESULT_SELECT).lean<RawResult[]>().exec();
  return rows.map(toRow);
};

export const findPublicResultsByEvent = async (eventId: Types.ObjectId): Promise<PublicResultRow[]> => {
  const rows = await ProjectResultModel.find({ eventId, status: "final" }).select(RESULT_SELECT).lean<RawResult[]>().exec();
  return rows.map(toRow);
};

type RawEvaluation = {
  _id: Types.ObjectId;
  evaluatorId: Types.ObjectId;
  formAssignmentId: Types.ObjectId;
  round?: number;
  finalPercentage?: number | null;
  generalFeedback?: string | null;
  updatedAt?: Date;
  submittedAt?: Date | null;
};

/** Avaliações ENVIADAS e não descartadas do projeto (o helper puro escolhe a rodada efetiva e aplica a visibilidade). */
export const findPublicEvaluationsByProject = async (projectId: Types.ObjectId): Promise<PublicEvaluationSource[]> => {
  const rows = await EvaluationModel.find({ projectId, contextType: "event", status: "completed", discarded: { $ne: true } })
    .select("evaluatorId formAssignmentId round finalPercentage generalFeedback submittedAt updatedAt")
    .sort({ submittedAt: -1, updatedAt: -1 })
    .limit(PUBLIC_EVALUATIONS_CAP)
    .lean<RawEvaluation[]>()
    .exec();
  return rows.map((row) => ({
    id: String(row._id),
    evaluatorId: String(row.evaluatorId),
    formAssignmentId: String(row.formAssignmentId),
    round: row.round ?? 1,
    finalPercentage: typeof row.finalPercentage === "number" ? row.finalPercentage : null,
    generalFeedback: row.generalFeedback ?? null,
    updatedAt: row.submittedAt ?? row.updatedAt ?? null,
  }));
};

/**
 * E-mails dos integrantes — lidos SÓ para reconhecer o autor logado; nunca entram em resposta. Fica separado do
 * `select` público de projetos (que não traz `groupMembers.email`).
 */
export const findProjectGroupEmails = async (projectId: Types.ObjectId): Promise<{ email?: string | null }[]> => {
  const project = await ProjectModel.findById(projectId).select("groupMembers.email").lean().exec();
  return (project as { groupMembers?: { email?: string | null }[] } | null)?.groupMembers ?? [];
};

export interface PublicRankingProjectRow {
  _id: Types.ObjectId;
  slug: string;
  name: string;
  image?: { url?: string | null } | null;
}

/** Projetos PÚBLICOS (publicados, com slug) entre os ids dados — o ranking só mostra o que a página pública também mostra. */
export const findPublicProjectsByIds = async (
  ids: Types.ObjectId[],
  baseFilter: Record<string, unknown>,
): Promise<PublicRankingProjectRow[]> => {
  if (ids.length === 0) return [];
  return ProjectModel.find({ ...baseFilter, _id: { $in: ids } })
    .select("slug name image.url")
    .lean<PublicRankingProjectRow[]>()
    .exec();
};
