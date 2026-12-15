import { isEventFinished } from "@app-types/features/event/event.structure.types";
import type { AwardDto } from "@domains/awards/services/award.service";
import type {
  PublicAward,
  PublicAwardProject,
  PublicEvaluationsAccess,
  PublicEvaluationsAccessState,
  PublicEvaluationsAudience,
  PublicProjectEvaluation,
} from "../dtos/publicProject.dto";

/**
 * Gate e mapeamento dos RESULTADOS públicos (nota média, nº de avaliações, premiação, avaliações/feedback).
 * Funções PURAS; as leituras ficam em `repositories/publicResults.repository.ts`.
 *
 * Regra de ouro: NENHUMA nota sai ao público enquanto o organizador não liberou os resultados (`isResultsPublic`).
 * Liberar = decisão explícita e reversível (`POST /events/:id/results/publish|unpublish`). Não existe ranking:
 * projetos se destacam pela premiação, que sai sempre que os resultados estão publicados.
 *   - Notas agregadas (`avgGrade`, `evaluationsCount`): publicado + `settings.evaluation.showGradesToPublic`
 *     ("Mostrar a nota dos projetos ao divulgar", padrão desligado). O autor vê a nota do próprio projeto.
 *   - Avaliações individuais (`evaluations[]`): além disso, só com `settings.evaluation.feedbackVisibleToPublic`
 *     ("Avaliações públicas") OU para o AUTOR logado (e-mail verificado = e-mail de um integrante).
 *   - Gestão (organizador, `canManageEvaluations`, admin): vê nota + avaliações no detalhe do projeto assim que o
 *     resultado é final (evento terminado), como PRÉVIA enquanto não publicado. Listas seguem fechadas.
 *   - `settings.evaluation.anonymous` esconde o avaliador de público e autor; a gestão vê (já vê no live/pós-evento).
 *   - Comentário escondido pela gestão (`publicFeedbackHiddenAt`) só aparece para a gestão.
 */

/** Dados mínimos do evento que o gate precisa. */
export interface PublicResultsGateEvent {
  status?: string | null;
  resultsPublishedAt?: Date | string | null;
  rankFrozenAt?: Date | string | null;
  evaluation?: { showGradesToPublic?: boolean | null } | null;
}

export const isResultsPublic = (event: PublicResultsGateEvent | null | undefined): boolean =>
  !!event && isEventFinished(event.status) && Boolean(event.resultsPublishedAt) && Boolean(event.rankFrozenAt);

/** Resultado final congelado (evento terminado): já há o que mostrar, publicado ou não. */
export const isResultsFinal = (event: PublicResultsGateEvent | null | undefined): boolean =>
  !!event && isEventFinished(event.status) && Boolean(event.rankFrozenAt);

/** Nota dos projetos aberta a qualquer visitante: publicado + a organização escolheu mostrar as notas. */
export const isGradesPublic = (event: PublicResultsGateEvent | null | undefined): boolean =>
  isResultsPublic(event) && event?.evaluation?.showGradesToPublic === true;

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

export interface PublicResultRowSource extends PublicResultSource {
  projectId: string;
  finalPercentage: number | null;
}

/* ───────────────────────── Premiação ───────────────────────── */

/**
 * Premiação como o público vê: só vencedores que são projetos públicos (publicados, com slug), na ordem dos prêmios;
 * prêmio sem nenhum vencedor público some. Nunca leva nota nem regra.
 */
export const buildPublicAwards = (awards: AwardDto[], projects: Map<string, PublicAwardProject>): PublicAward[] =>
  awards.flatMap((award) => {
    const winners = award.winners.flatMap((winner) => {
      const project = projects.get(winner.projectId);
      return project ? [project] : [];
    });
    if (winners.length === 0) return [];
    return [{ id: award.id, name: award.name, description: award.description, icon: award.icon, projects: winners }];
  });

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
  /** A nota de cada avaliação pode sair? (sem ela, só o comentário). */
  showGrades?: boolean;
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
  /** `settings.evaluation.showGradesToPublic`. */
  gradesPublic: boolean;
  feedbackVisibleToPublic: boolean;
  anonymous: boolean;
  audience: PublicEvaluationsAudience;
}): EvaluationsAccessResolution => {
  const isManager = input.audience === "manager";
  const resultsOpen = input.resultsPublic || (isManager && input.resultsFinal);
  // Nota: gestão e autor sempre; visitante só com a nota pública ligada.
  const showResults = resultsOpen && (input.gradesPublic || input.audience !== "public");
  const showEvaluations = resultsOpen && (input.feedbackVisibleToPublic || input.audience !== "public");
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
    showGrades: showResults,
    showEvaluator: !input.anonymous || isManager,
    showHiddenFeedback: isManager,
    access: {
      state,
      audience: input.audience,
      preview: isManager && resultsOpen && !input.resultsPublic,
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
      const grade =
        input.visibility.showGrades !== false && typeof row.finalPercentage === "number"
          ? round2((row.finalPercentage / 100) * input.maxScore)
          : null;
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
