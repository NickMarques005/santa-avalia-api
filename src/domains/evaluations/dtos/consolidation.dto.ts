import type { ConsolidationMethod } from "../utils/consolidation/consolidation.helper";
import type { GradeMode } from "../utils/scoring/gradeMode.helper";
import type { ProjectResultStatus } from "@app-types/models/projectResult.model.types";

/** Respostas da consolidação (Fase 4b) — contratos consumidos pelo front (4c-5/4c-6). */

export interface ConsolidatedEntryDto {
    evaluationId: string;
    /** Id do User, ou `external:<inviteId>` para avaliador externo (magic link). */
    evaluatorId: string;
    evaluatorName: string | null;
    /** Avaliador externo: sem perfil/avatar — a UI mostra o selo "Externo". */
    isExternal: boolean;
    /** Avaliou por convite (magic link) com a própria conta — selo "Convidado". */
    isInvited: boolean;
    /** Nota na escala do formulário. */
    grade: number;
    percentage: number;
    /** Desvio da média consolidada, em pontos da escala do formulário. */
    deviation: number | null;
    /** Peso na média (1 na simples). */
    weight: number;
    outlier: boolean;
    discarded: boolean;
    discardReason: string | null;
    discardedAt: string | null;
    /** Comentário geral que o avaliador deixou ao enviar (só a gestão enxerga esta visão). */
    generalFeedback: string | null;
    /** Comentário escondido da página pública do projeto pela gestão. */
    publicFeedbackHidden: boolean;
    submittedAt: string | null;
}

/** Avaliação concluída sem nota (formulário sem nota): fica fora da média, mas a gestão vê quem avaliou. */
export type UngradedEntryDto = Omit<ConsolidatedEntryDto, "grade" | "percentage"> & { grade: null; percentage: null };

/** `GET /events/:eventId/projects/:projectId/form-assignments/:formAssignmentId/consolidated` */
export interface ConsolidatedResultDto {
    contextType: "event";
    formAssignmentId: string;
    formId: string;
    formTitle: string | null;
    projectId: string;
    gradeMode: GradeMode;
    maxScore: number;
    /** Média consolidada na escala do formulário / em percentual — `null` sem avaliação válida (nunca 0). */
    finalGrade: number | null;
    finalPercentage: number | null;
    /** Método configurado no evento / realmente aplicado (ponderada sem pesos vira simples). */
    method: ConsolidationMethod;
    effectiveMethod: ConsolidationMethod;
    weightsFallback: boolean;
    evaluationsConsidered: number;
    /** Avaliadores do vínculo hoje (designados + quem se adicionou no vínculo aberto) — o "Y" de "X de Y avaliações". */
    expectedEvaluators: number;
    evaluationsDiscarded: number;
    outlierThresholdPoints: number | null;
    /** Atalho: as entradas sinalizadas como outlier (mesmas de `entries`). */
    outliers: ConsolidatedEntryDto[];
    entries: ConsolidatedEntryDto[];
    ungradedEntries: UngradedEntryDto[];
    computedAt: string;
}

export interface ProjectResultFormScoreDto {
    formAssignmentId: string;
    formId: string;
    formTitle: string | null;
    relativeWeight: number;
    maxScore: number;
    percentage: number;
    score: number;
    evaluationsCount: number;
    discardedCount: number;
    outlierEvaluationIds: string[];
}

/**
 * Revisão pós-encerramento (Fase 5): a nota mudou DEPOIS do congelamento (descartar/restaurar avaliação).
 * `closingDisplayScore` = a nota que o projeto tinha ao encerrar (`null` = sem nota na época); só faz sentido com `revised`.
 */
export interface ResultRevisionDto {
    revised: boolean;
    /** Quantas vezes a nota mudou depois de congelada. */
    revision: number;
    revisedAt: string | null;
    closingDisplayScore: number | null;
}

/** `GET /events/:eventId/projects/:projectId/result` */
export interface ProjectResultDto extends ResultRevisionDto {
    projectId: string;
    projectName: string;
    status: ProjectResultStatus;
    method: ConsolidationMethod;
    finalPercentage: number | null;
    displayScore: number | null;
    displayMaxScore: number;
    evaluationsCount: number;
    /** `null` = sem nota (fora do ranking). */
    rank: number | null;
    tied: boolean;
    rankedCount: number;
    perFormScores: ProjectResultFormScoreDto[];
    computedAt: string | null;
}

/**
 * O que o AVALIADOR vê do resultado de um projeto que avaliou (`evaluation.resultsVisibleToEvaluators`, evento
 * terminado): nota, posição e nota por formulário — sem pesos, descartes, outliers nem revisão (internos da organização).
 */
export type EvaluatorProjectResultDto = Omit<ProjectResultDto, keyof ResultRevisionDto | "perFormScores"> & {
    perFormScores: Omit<ProjectResultFormScoreDto, "relativeWeight" | "discardedCount" | "outlierEvaluationIds">[];
};

export interface EventResultItemDto extends ResultRevisionDto {
    projectId: string;
    projectName: string;
    projectImage: string | null;
    rank: number | null;
    tied: boolean;
    finalPercentage: number | null;
    displayScore: number | null;
    displayMaxScore: number;
    evaluationsCount: number;
    /** Formulários que produziram nota para o projeto. */
    formsCount: number;
    /** Avaliações sinalizadas como outlier (não descartadas) somando os formulários. */
    outlierCount: number;
    computedAt: string | null;
}

/** `GET /events/:eventId/results` */
export interface EventResultsDto {
    eventId: string;
    /** `final` só com o evento encerrado. */
    status: ProjectResultStatus;
    /** Quando o resultado foi congelado no encerramento (Fase 5); `null` = ainda não (em andamento ou encerrado antes da Fase 5). */
    frozenAt: string | null;
    /** Quando o organizador liberou os resultados ao público/participantes (Fase 6); `null` = não publicados. */
    resultsPublishedAt: string | null;
    method: ConsolidationMethod;
    summary: { totalProjects: number; rankedCount: number; unrankedCount: number; revisedCount: number };
    items: EventResultItemDto[];
}
