import { isEventFinished } from "@app-types/features/event/event.structure.types";
import { rankResults } from "@domains/evaluations/utils/consolidation/consolidation.helper";
import type { PublicProjectEvaluation, PublicProjectRankingItem } from "../dtos/publicProject.dto";

/**
 * Gate e mapeamento dos RESULTADOS públicos (nota média, nº de avaliações, ranking, avaliações/feedback) — Fase 6.
 * Funções PURAS; as leituras ficam em `repositories/publicResults.repository.ts`.
 *
 * Regra de ouro: NENHUMA nota sai pela API pública enquanto o organizador não liberou os resultados
 * (`isResultsPublic`). Liberar = decisão explícita e reversível (`POST /events/:id/results/publish|unpublish`).
 *   - Notas agregadas (`avgGrade`, `evaluationsCount`, ranking): evento encerrado + congelado + publicado.
 *   - Avaliações individuais (`evaluations[]`): além disso, só com `settings.evaluation.feedbackVisibleToPublic`
 *     OU para o AUTOR do projeto logado (e-mail verificado = e-mail de um integrante). O nome/avatar do avaliador
 *     segue `settings.evaluation.anonymous` para TODOS, inclusive para o autor.
 */

/** Dados mínimos do evento que o gate precisa. */
export interface PublicResultsGateEvent {
  status?: string | null;
  resultsPublishedAt?: Date | string | null;
  rankFrozenAt?: Date | string | null;
}

export const isResultsPublic = (event: PublicResultsGateEvent | null | undefined): boolean =>
  !!event && isEventFinished(event.status) && Boolean(event.resultsPublishedAt) && Boolean(event.rankFrozenAt);

/**
 * Ordenar por nota numa lista de UM evento só é permitido quando ele liberou os resultados. Numa lista que mistura
 * eventos (liberações diferentes) a ordem por nota revelaria a posição dos projetos de eventos ainda fechados —
 * por isso a lista global (`undefined`) nunca libera.
 */
export const canSortPublicProjectsByGrade = (event?: PublicResultsGateEvent | null): boolean =>
  event ? isResultsPublic(event) : false;

/* ───────────────────────── Nota por projeto ───────────────────────── */

/** Resultado de um projeto já liberado ao público (na escala `maxScore` do evento). */
export interface PublicProjectResult {
  avgGrade: number | null;
  evaluationsCount: number | null;
  maxScore: number | null;
}

export interface PublicResultSource {
  displayScore: number | null;
  displayMaxScore: number;
  evaluationsCount: number;
}

const round2 = (value: number): number => Math.round(value * 100) / 100;

export const toPublicProjectResult = (row: PublicResultSource): PublicProjectResult => ({
  avgGrade: typeof row.displayScore === "number" ? round2(row.displayScore) : null,
  evaluationsCount: row.evaluationsCount,
  maxScore: row.displayMaxScore,
});

/* ───────────────────────── Ranking ───────────────────────── */

export interface PublicRankingSource extends PublicResultSource {
  projectId: string;
  finalPercentage: number | null;
}

export interface PublicRankingProject {
  slug: string;
  name: string;
  avatarUrl: string | null;
}

/**
 * Top `limit` do evento. Mesmo critério do painel do organizador (`rankResults`: empate divide a posição, "1, 1, 3");
 * projeto sem nota fica de fora, assim como projeto que não é público (sem slug/não publicado).
 */
export const buildPublicRanking = (
  results: PublicRankingSource[],
  projects: Map<string, PublicRankingProject>,
  limit: number,
): PublicProjectRankingItem[] => {
  const rankable = results
    .filter((result) => projects.has(result.projectId))
    .map((result) => ({ ...result, name: projects.get(result.projectId)!.name }));

  return rankResults(rankable)
    .flatMap(({ item, rank }) => {
      if (rank === null) return [];
      const project = projects.get(item.projectId)!;
      const entry: PublicProjectRankingItem = {
        rank,
        id: item.projectId,
        slug: project.slug,
        name: project.name,
        avatarUrl: project.avatarUrl,
        avgGrade: typeof item.displayScore === "number" ? round2(item.displayScore) : null,
        evaluationsCount: item.evaluationsCount,
        maxScore: item.displayMaxScore,
      };
      return [entry];
    })
    .slice(0, limit);
};

/* ───────────────────────── Avaliações exibíveis ───────────────────────── */

export interface PublicEvaluationSource {
  id: string;
  evaluatorId: string;
  formAssignmentId: string;
  round: number;
  /** Nota normalizada (0–100) da avaliação; `null` = formulário sem nota. */
  finalPercentage: number | null;
  generalFeedback?: string | null;
  updatedAt?: Date | string | null;
}

export interface EvaluationVisibility {
  /** A lista `evaluations[]` pode sair? */
  showEvaluations: boolean;
  /** Nome/avatar do avaliador podem sair? (`anonymous` vale para todos, inclusive o autor) */
  showEvaluator: boolean;
}

export const resolveEvaluationVisibility = (input: {
  resultsPublic: boolean;
  feedbackVisibleToPublic: boolean;
  anonymous: boolean;
  viewerIsAuthor: boolean;
}): EvaluationVisibility => ({
  showEvaluations: input.resultsPublic && (input.feedbackVisibleToPublic || input.viewerIsAuthor),
  showEvaluator: !input.anonymous,
});

/**
 * O que conta é a rodada EFETIVA de cada formulário (a última com avaliação enviada e não descartada — a mesma que a
 * consolidação usa); rodadas antigas não aparecem como se fossem a avaliação atual.
 */
export const selectEffectiveRoundEvaluations = <T extends { formAssignmentId: string; round: number }>(rows: T[]): T[] => {
  const lastRound = new Map<string, number>();
  for (const row of rows) lastRound.set(row.formAssignmentId, Math.max(lastRound.get(row.formAssignmentId) ?? 0, row.round));
  return rows.filter((row) => row.round === lastRound.get(row.formAssignmentId));
};

const toIso = (value: Date | string | null | undefined): string | null => {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
};

export interface PublicEvaluator {
  name: string;
  avatarUrl: string | null;
}

/**
 * `maxScore` = escala de exibição do evento (a mesma do `avgGrade`): a nota normalizada de cada avaliação é
 * reescalada para ela. Avaliação sem nota E sem comentário não tem o que mostrar e é omitida.
 */
export const mapPublicEvaluations = (input: {
  rows: PublicEvaluationSource[];
  evaluators: Map<string, PublicEvaluator>;
  maxScore: number;
  visibility: EvaluationVisibility;
}): PublicProjectEvaluation[] => {
  if (!input.visibility.showEvaluations) return [];

  return selectEffectiveRoundEvaluations(input.rows)
    .flatMap((row) => {
      const feedback = row.generalFeedback?.trim() ? row.generalFeedback.trim() : null;
      const grade = typeof row.finalPercentage === "number" ? round2((row.finalPercentage / 100) * input.maxScore) : null;
      if (grade === null && feedback === null) return [];

      const evaluator = input.visibility.showEvaluator ? input.evaluators.get(row.evaluatorId) : undefined;
      const evaluation: PublicProjectEvaluation = {
        id: row.id,
        evaluatorName: evaluator?.name ?? null,
        evaluatorAvatarUrl: evaluator?.avatarUrl ?? null,
        status: "completed",
        finalGrade: grade,
        generalFeedback: feedback,
        submittedAt: toIso(row.updatedAt),
      };
      return [evaluation];
    })
    .sort((a, b) => (b.submittedAt ?? "").localeCompare(a.submittedAt ?? ""));
};
