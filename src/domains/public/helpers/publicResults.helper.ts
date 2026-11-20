import { isEventFinished } from "@app-types/features/event/event.structure.types";
import { rankResults } from "@domains/evaluations/utils/consolidation/consolidation.helper";
import type {
  PublicEvaluationsAccess,
  PublicEvaluationsAccessState,
  PublicEvaluationsAudience,
  PublicProjectEvaluation,
  PublicProjectRankingItem,
} from "../dtos/publicProject.dto";

/**
 * Gate e mapeamento dos RESULTADOS públicos (nota média, nº de avaliações, ranking, avaliações/feedback) — Fase 6.
 * Funções PURAS; as leituras ficam em `repositories/publicResults.repository.ts`.
 *
 * Regra de ouro: NENHUMA nota sai ao público enquanto o organizador não liberou os resultados (`isResultsPublic`).
 * Liberar = decisão explícita e reversível (`POST /events/:id/results/publish|unpublish`).
 *   - Notas agregadas (`avgGrade`, `evaluationsCount`, ranking): evento encerrado + congelado + publicado.
 *   - Avaliações individuais (`evaluations[]`): além disso, só com `settings.evaluation.feedbackVisibleToPublic`
 *     ("Avaliações públicas") OU para o AUTOR logado (e-mail verificado = e-mail de um integrante).
 *   - Gestão (organizador, `canManageEvaluations`, admin): vê nota + avaliações no detalhe do projeto assim que o
 *     resultado é final (evento terminado), como PRÉVIA enquanto não publicado. Ranking/listas seguem fechados.
 *   - `settings.evaluation.anonymous` esconde o avaliador de público e autor; a gestão vê (já vê no live/pós-evento).
 *   - Comentário escondido pela gestão (`publicFeedbackHiddenAt`) só aparece para a gestão.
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
/** Resultado final congelado (evento terminado): já há o que mostrar, publicado ou não. */
export const isResultsFinal = (event: PublicResultsGateEvent | null | undefined): boolean =>
  !!event && isEventFinished(event.status) && Boolean(event.rankFrozenAt);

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
  disciplines?: { id: string; name: string }[];
}

/**
 * Top `limit` do evento. Mesmo critério do painel do organizador (`rankResults`: empate divide a posição, "1, 1, 3");
 * projeto sem nota fica de fora, assim como projeto que não é público (sem slug/não publicado). A posição é a OFICIAL:
 * calculada sobre todos os resultados e só depois esconde quem não é público — um projeto retirado na emergência
 * (conta no ranking, mas não aparece) não faz os de baixo "subirem" em relação ao painel e aos relatórios.
 */
export const buildPublicRanking = (
  results: PublicRankingSource[],
  projects: Map<string, PublicRankingProject>,
  limit: number,
): PublicProjectRankingItem[] => {
  const all = results.map((result) => ({ ...result, name: projects.get(result.projectId)?.name ?? "" }));

  return rankResults(all)
    .flatMap(({ item, rank }) => {
      const project = projects.get(item.projectId);
      if (rank === null || !project) return [];
      const entry: PublicProjectRankingItem = {
        rank,
        id: item.projectId,
        slug: project.slug,
        name: project.name,
        avatarUrl: project.avatarUrl,
        avgGrade: typeof item.displayScore === "number" ? round2(item.displayScore) : null,
        evaluationsCount: item.evaluationsCount,
        maxScore: item.displayMaxScore,
        disciplines: project.disciplines ?? [],
      };
      return [entry];
    })
    .slice(0, limit);
};

/* ───────────────────────── Avaliações exibíveis ───────────────────────── */

export interface PublicEvaluationSource {
  id: string;
  /** Id do User, ou `external:<inviteId>` (avaliador externo). */
  evaluatorId: string;
  /** Nome do avaliador externo (magic link); `null` = membro. */
  externalName?: string | null;
  formAssignmentId: string;
  /** Nota normalizada (0–100) da avaliação; `null` = formulário sem nota. */
  finalPercentage: number | null;
  generalFeedback?: string | null;
  /** Gestão escondeu o comentário da página pública. */
  publicFeedbackHidden?: boolean;
  updatedAt?: Date | string | null;
}

export interface EvaluationVisibility {
  /** A lista `evaluations[]` pode sair? */
  showEvaluations: boolean;
  /** Nome/avatar do avaliador podem sair? */
  showEvaluator: boolean;
  /** Comentário escondido pela gestão sai (com selo)? Só para a gestão. */
  showHiddenFeedback?: boolean;
}

export interface EvaluationsAccessResolution extends EvaluationVisibility {
  /** Nota agregada (`avgGrade`/`evaluationsCount`) pode sair? */
  showResults: boolean;
  access: PublicEvaluationsAccess;
}

/** Regra única de quem vê nota/avaliações no detalhe público do projeto (e por quê — `access.state`). */
export const resolveEvaluationVisibility = (input: {
  resultsFinal: boolean;
  resultsPublic: boolean;
  feedbackVisibleToPublic: boolean;
  anonymous: boolean;
  audience: PublicEvaluationsAudience;
}): EvaluationsAccessResolution => {
  const isManager = input.audience === "manager";
  const showResults = input.resultsPublic || (isManager && input.resultsFinal);
  const showEvaluations = showResults && (input.feedbackVisibleToPublic || input.audience !== "public");
  const state: PublicEvaluationsAccessState = showEvaluations
    ? "visible"
    : !input.resultsFinal
      ? "event_not_finished"
      : !input.resultsPublic
        ? "results_unpublished"
        : "authors_only";

  return {
    showResults,
    showEvaluations,
    showEvaluator: !input.anonymous || isManager,
    showHiddenFeedback: isManager,
    access: {
      state,
      audience: input.audience,
      preview: isManager && showResults && !input.resultsPublic,
      feedbackPublic: input.feedbackVisibleToPublic,
      evaluatorsAnonymous: input.anonymous,
      settingsEventId: null,
      publishEventId: null,
    },
  };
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

  return input.rows
    .flatMap((row) => {
      const hidden = row.publicFeedbackHidden === true;
      const rawFeedback = row.generalFeedback?.trim() ? row.generalFeedback.trim() : null;
      const feedback = hidden && !input.visibility.showHiddenFeedback ? null : rawFeedback;
      const grade = typeof row.finalPercentage === "number" ? round2((row.finalPercentage / 100) * input.maxScore) : null;
      if (grade === null && feedback === null) return [];

      const evaluator = input.visibility.showEvaluator ? input.evaluators.get(row.evaluatorId) : undefined;
      const evaluation: PublicProjectEvaluation = {
        id: row.id,
        evaluatorName: evaluator?.name ?? null,
        evaluatorAvatarUrl: evaluator?.avatarUrl ?? null,
        finalGrade: grade,
        generalFeedback: feedback,
        feedbackHidden: hidden && feedback !== null,
        submittedAt: toIso(row.updatedAt),
      };
      return [evaluation];
    })
    .sort((a, b) => (b.submittedAt ?? "").localeCompare(a.submittedAt ?? ""));
};
