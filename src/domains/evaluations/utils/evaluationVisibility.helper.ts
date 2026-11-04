import { isEventFinished } from "@app-types/features/event/event.structure.types";
import type { EventSettings } from "@app-types/features/event/event.settings.types";
import { resolveEventSettings } from "@domains/events/helpers/resolveEventSettings";
import type { EvaluatorProjectResultDto, ProjectResultDto } from "../dtos/consolidation.dto";

/**
 * O que o AVALIADOR enxerga da própria avaliação. O motivo do descarte (e quem descartou) é decisão interna do
 * organizador: o avaliador sabe que `discarded` é true, não por quê. Aplicar em toda saída endereçada ao avaliador
 * (leitura própria, listagem "minhas" e o payload da room pessoal); a visão de gestão não passa por aqui.
 */
export const toEvaluatorView = <T extends { discardReason?: unknown; discardedById?: unknown }>(
    evaluation: T,
): Omit<T, "discardReason" | "discardedById"> => {
    const { discardReason: _reason, discardedById: _by, ...rest } = evaluation;
    return rest;
};

export type ProjectResultAccess = "released" | "not_released" | "after_event_end" | "needs_submission";

/**
 * `evaluation.resultsVisibleToEvaluators`: com o evento terminado (resultado congelado) e a configuração ligada, o
 * avaliador vê o resultado consolidado dos projetos que ele avaliou. Antes disso, ou desligada, só a organização vê.
 * Quando não vê, devolve o MOTIVO na ordem em que a pessoa consegue agir: sem liberação não há o que esperar; com
 * liberação, espera o fim do evento; só então falta ela enviar a própria avaliação.
 */
export const resolveProjectResultAccess = (
    event: { status?: string | null; settings?: EventSettings | null },
    evaluatedTheProject: boolean,
): ProjectResultAccess => {
    if (resolveEventSettings(event.settings).evaluation.resultsVisibleToEvaluators !== true) return "not_released";
    if (!isEventFinished(event.status)) return "after_event_end";
    return evaluatedTheProject ? "released" : "needs_submission";
};

export const canEvaluatorViewResults = (
    event: { status?: string | null; settings?: EventSettings | null },
    evaluatedTheProject: boolean,
): boolean => resolveProjectResultAccess(event, evaluatedTheProject) === "released";

/** Resultado do projeto como o avaliador pode ver: sem pesos, descartes, outliers nem revisão. */
export const toEvaluatorProjectResult = (result: ProjectResultDto): EvaluatorProjectResultDto => ({
    projectId: result.projectId,
    projectName: result.projectName,
    status: result.status,
    method: result.method,
    finalPercentage: result.finalPercentage,
    displayScore: result.displayScore,
    displayMaxScore: result.displayMaxScore,
    evaluationsCount: result.evaluationsCount,
    rank: result.rank,
    tied: result.tied,
    rankedCount: result.rankedCount,
    computedAt: result.computedAt,
    perFormScores: result.perFormScores.map((score) => ({
        formAssignmentId: score.formAssignmentId,
        formId: score.formId,
        formTitle: score.formTitle,
        round: score.round,
        maxScore: score.maxScore,
        percentage: score.percentage,
        score: score.score,
        evaluationsCount: score.evaluationsCount,
    })),
});
