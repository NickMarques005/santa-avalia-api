import { EvaluationStatus, isEvaluationDone } from "@domains/evaluations/models/evaluation.model.types";
import type { EventResultItemDto, EventResultsDto } from "@domains/evaluations/dtos/consolidation.dto";
import {
  PostEventEvaluatorEngagement,
  PostEventEvaluatorProgress,
  PostEventParticipation,
  PostEventParticipationItem,
  PostEventProjectCoverage,
  PostEventProjectFlag,
  PostEventProjectRow,
  PostEventProjectsPage,
  PostEventProjectsQuery,
  PostEventResultSummary,
  PostEventResultVisibility,
} from "../dtos/eventPostEvent.dto";

const PODIUM_LAST_RANK = 3;
const DEFAULT_MAX_SCORE = 10;

const round2 = (value: number) => Math.round(value * 100) / 100;

export const SCORE_BUCKETS = 10;

/** Histograma das notas em `SCORE_BUCKETS` faixas iguais de 0 a `maxScore` (a nota máxima entra na última). */
export const buildScoreDistribution = (scores: number[], maxScore: number): number[] => {
  if (scores.length === 0 || maxScore <= 0) return [];
  const buckets = new Array<number>(SCORE_BUCKETS).fill(0);
  for (const score of scores) {
    const index = Math.floor((Math.min(Math.max(score, 0), maxScore) / maxScore) * SCORE_BUCKETS);
    buckets[Math.min(index, SCORE_BUCKETS - 1)] += 1;
  }
  return buckets;
};

export interface EvaluatorProgressRow {
  key: string;
  memberId: string | null;
  externalName: string | null;
  total: number;
  completed: number;
  lastSubmittedAt?: Date | null;
}

/** Engajamento + progresso por avaliador; quem tem menos % concluída vem primeiro (é o que a gestão procura). */
export const buildEvaluatorEngagement = (
  rows: EvaluatorProgressRow[],
  users: Map<string, { name?: string; avatar?: string }>,
): PostEventEvaluatorEngagement => {
  const evaluators: PostEventEvaluatorProgress[] = rows.map((row) => {
    const user = row.memberId ? users.get(row.memberId) : undefined;
    return {
      key: row.key,
      name: row.memberId ? (user?.name || "Avaliador removido") : (row.externalName ?? "Avaliador externo"),
      avatarUrl: user?.avatar || null,
      external: !row.memberId,
      completed: row.completed,
      total: row.total,
    };
  });
  const ratio = (item: PostEventEvaluatorProgress) => (item.total > 0 ? item.completed / item.total : 1);
  evaluators.sort((a, b) => ratio(a) - ratio(b) || a.name.localeCompare(b.name, "pt-BR"));

  const lastActivity = Math.max(0, ...rows.map((row) => row.lastSubmittedAt?.getTime() ?? 0));

  return {
    total: evaluators.length,
    active: evaluators.filter((item) => item.completed > 0).length,
    lastActivityAt: lastActivity > 0 ? new Date(lastActivity).toISOString() : null,
    evaluators,
  };
};

export const resolveResultVisibility =(canViewResults: boolean, publishedAt: string | null): PostEventResultVisibility =>
  canViewResults ? "full" : publishedAt ? "published" : "hidden";

export const summarizePostEventResult = (
  results: Pick<EventResultsDto, "items" | "summary" | "resultsPublishedAt">,
  visibility: PostEventResultVisibility,
): PostEventResultSummary => {
  const scored = results.items.filter(
    (item): item is EventResultItemDto & { rank: number; displayScore: number } =>
      item.rank !== null && typeof item.displayScore === "number",
  );
  const maxScore = scored[0]?.displayMaxScore ?? results.items[0]?.displayMaxScore ?? DEFAULT_MAX_SCORE;
  const base = {
    visibility,
    publishedAt: results.resultsPublishedAt,
    maxScore,
    rankedCount: results.summary.rankedCount,
    totalProjects: results.summary.totalProjects,
  };
  if (visibility === "hidden") return { ...base, average: null, podium: [], distribution: [] };

  return {
    ...base,
    distribution: buildScoreDistribution(
      scored.map((item) => item.displayScore),
      maxScore,
    ),
    average: scored.length > 0 ? round2(scored.reduce((sum, item) => sum + item.displayScore, 0) / scored.length) : null,
    podium: scored
      .filter((item) => item.rank <= PODIUM_LAST_RANK)
      .sort((a, b) => a.rank - b.rank || a.projectName.localeCompare(b.projectName, "pt-BR"))
      .map((item) => ({
        projectId: item.projectId,
        projectName: item.projectName,
        projectImage: item.projectImage,
        rank: item.rank,
        tied: item.tied,
        score: round2(item.displayScore),
      })),
  };
};

export interface ProjectStatusCountRow {
  projectId: string;
  status: EvaluationStatus;
  count: number;
}

export const resolveProjectCoverage = (completed: number, total: number): PostEventProjectCoverage =>
  total > 0 && completed === total ? "complete" : completed > 0 ? "partial" : "none";

const flagsOf = (item: EventResultItemDto): PostEventProjectFlag[] => {
  const flags: PostEventProjectFlag[] = [];
  if (item.revised) flags.push("revised");
  if (item.outlierCount > 0) flags.push("outlier");
  if (item.rank === null) flags.push("unrated");
  return flags;
};

/** Uma linha por projeto rankeável; nota e sinalizações só para quem vê o resultado consolidado. Ordem: nome. */
export const buildPostEventProjectRows = (
  items: EventResultItemDto[],
  statusRows: ProjectStatusCountRow[],
  canViewResults: boolean,
): PostEventProjectRow[] => {
  const counts = new Map<string, { total: number; completed: number }>();
  for (const row of statusRows) {
    const entry = counts.get(row.projectId) ?? { total: 0, completed: 0 };
    entry.total += row.count;
    // Realizada (enviada ou grupo não compareceu): "não compareceu" não deixa o projeto com cobertura parcial.
    if (isEvaluationDone(row.status)) entry.completed += row.count;
    counts.set(row.projectId, entry);
  }

  return items
    .map((item) => {
      const { total, completed } = counts.get(item.projectId) ?? { total: 0, completed: 0 };
      return {
        projectId: item.projectId,
        projectName: item.projectName,
        projectImage: item.projectImage,
        completedEvaluations: completed,
        totalEvaluations: total,
        coverage: resolveProjectCoverage(completed, total),
        score: canViewResults && item.displayScore !== null ? round2(item.displayScore) : null,
        maxScore: item.displayMaxScore,
        rank: canViewResults ? item.rank : null,
        tied: canViewResults && item.tied,
        flags: canViewResults ? flagsOf(item) : [],
      };
    })
    .sort((a, b) => a.projectName.localeCompare(b.projectName, "pt-BR"));
};

const normalize = (value: string) =>
  value
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();

export const pagePostEventProjects = (
  rows: PostEventProjectRow[],
  query: PostEventProjectsQuery,
  canViewResults: boolean,
): PostEventProjectsPage => {
  const coverageCounts: Record<PostEventProjectCoverage, number> = { complete: 0, partial: 0, none: 0 };
  for (const row of rows) coverageCounts[row.coverage] += 1;

  const term = query.search ? normalize(query.search) : "";
  const filtered = rows.filter(
    (row) => (!term || normalize(row.projectName).includes(term)) && (!query.coverage || row.coverage === query.coverage),
  );
  // Sem visão do resultado não há nota/colocação: ordena só por nome.
  const sort = canViewResults ? (query.sort ?? "rank") : query.sort === "nameDesc" ? "nameDesc" : "nameAsc";
  const byName = (a: PostEventProjectRow, b: PostEventProjectRow) => a.projectName.localeCompare(b.projectName, "pt-BR");
  filtered.sort((a, b) => {
    if (sort === "nameAsc") return byName(a, b);
    if (sort === "nameDesc") return byName(b, a);
    if (a.rank == null || b.rank == null) return Number(a.rank == null) - Number(b.rank == null) || byName(a, b);
    return (sort === "rank" ? a.rank - b.rank : b.rank - a.rank) || byName(a, b);
  });
  const start = (query.page - 1) * query.pageSize;

  return {
    items: filtered.slice(start, start + query.pageSize),
    total: filtered.length,
    page: query.page,
    pageSize: query.pageSize,
    coverageCounts,
    canViewResults,
  };
};

export interface OwnEvaluationRow {
  evaluationId: string;
  projectId: string;
  formId: string;
  status: EvaluationStatus;
  grade: number | null;
}

export const buildPostEventParticipation = (
  rows: OwnEvaluationRow[],
  projects: Map<string, { name: string; disciplineName: string | null; image?: string | null }>,
  formScales: Map<string, number>,
  ungradedForms: Set<string> = new Set(),
): PostEventParticipation | null => {
  if (rows.length === 0) return null;
  const items: PostEventParticipationItem[] = rows
    .map((row) => ({
      evaluationId: row.evaluationId,
      projectId: row.projectId,
      projectName: projects.get(row.projectId)?.name ?? "",
      projectImage: projects.get(row.projectId)?.image ?? null,
      disciplineName: projects.get(row.projectId)?.disciplineName ?? null,
      status: row.status,
      graded: row.grade !== null || !ungradedForms.has(row.formId),
      grade: row.status === "completed" && row.grade !== null ? round2(row.grade) : null,
      maxScore: formScales.get(row.formId) ?? DEFAULT_MAX_SCORE,
    }))
    .sort((a, b) => Number(isEvaluationDone(b.status)) - Number(isEvaluationDone(a.status)) || a.projectName.localeCompare(b.projectName, "pt-BR"));
  // Realizadas: enviadas + grupo não compareceu (nota só nas enviadas, acima).
  const completed = items.filter((item) => isEvaluationDone(item.status)).length;
  return { total: items.length, completed, notCompleted: items.length - completed, items };
};
