import { Types } from "mongoose";
import { WithDocument } from "./generic.model.types";

export const PROJECT_RESULT_STATUSES = ["provisional", "final"] as const;
/** `provisional` = evento em andamento (pode mudar a cada envio/descarte); `final` = evento encerrado. */
export type ProjectResultStatus = (typeof PROJECT_RESULT_STATUSES)[number];

/** Nota de UM formulário no resultado do projeto (só formulários que produzem nota). */
export interface IProjectResultFormScore {
    formAssignmentId: Types.ObjectId;
    formId: Types.ObjectId;
    /** Round consolidado (o último com avaliação válida). */
    round: number;
    /** Peso aplicado (0–100), renormalizado entre os formulários com nota — soma 100. */
    relativeWeight: number;
    maxScore: number;
    percentage: number;
    /** `percentage` na escala do formulário. */
    score: number;
    evaluationsCount: number;
    discardedCount: number;
    outlierEvaluationIds: Types.ObjectId[];
}

/**
 * Resultado consolidado de 1 projeto num evento (collection `project_results`, único por `eventId + projectId`).
 * É um CACHE recalculável a partir das avaliações — o recálculo é marcado por `staleAt` e feito pelo loop de manutenção
 * (ou na leitura, se alguém pedir antes). A posição (`rank`) NÃO é gravada: muda quando QUALQUER projeto muda, então é
 * calculada na leitura do ranking.
 */
export interface IProjectResult {
    eventId: Types.ObjectId;
    projectId: Types.ObjectId;
    /** Média final em percentual (0–100); `null` = nenhum formulário com nota ainda (nunca 0 por ausência). */
    finalPercentage: number | null;
    /** `finalPercentage` na escala de exibição (`displayMaxScore`) — é o que vai para `Project.totalGrade`. */
    displayScore: number | null;
    displayMaxScore: number;
    perFormScores: IProjectResultFormScore[];
    /** Total de avaliações consideradas (soma dos formulários). */
    evaluationsCount: number;
    status: ProjectResultStatus;
    /** Método de consolidação do evento no momento do cálculo. */
    method: "simpleMean" | "weightedMean";
    computedAt: Date | null;
    /** Preenchido quando algo mudou desde `computedAt` e o resultado precisa ser recalculado. */
    staleAt: Date | null;
    /** Nota do projeto NO ENCERRAMENTO (snapshot do congelamento, Fase 5) — `undefined`/`null` = não congelado ou sem nota. */
    closingPercentage?: number | null;
    closingDisplayScore?: number | null;
    /** Última vez que um recálculo DEPOIS do congelamento mudou a nota (descartar/restaurar avaliação). */
    revisedAt?: Date | null;
    /** Quantas vezes a nota mudou depois do congelamento. */
    revision?: number;
}

/** Cache gravado pelo sistema — sem auditoria de autor. */
export type ProjectResultDocument = WithDocument<IProjectResult>;
