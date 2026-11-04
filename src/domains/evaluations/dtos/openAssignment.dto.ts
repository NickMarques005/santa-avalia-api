import type { Evaluation } from "@app-types/features/evaluation/evaluation.types";
import type { EvaluationStatus } from "@app-types/models/evaluation.model.types";

/**
 * Vínculos abertos que o usuário pode avaliar, agrupados por projeto.
 * `available` = pode começar agora · `scheduled` = a sessão do vínculo ainda não abriu · `mine` = já tem avaliação
 * (o front mostra "Continuar") · `full` = o teto de avaliadores foi atingido.
 */
export type OpenAssignmentState = "available" | "scheduled" | "mine" | "full";

export interface OpenAssignmentFormDto {
    formAssignmentId: string;
    formId: string;
    formTitle: string;
    state: OpenAssignmentState;
    /** Vagas restantes; `null` quando o usuário já está no vínculo (não ocupa vaga nova). */
    slotsLeft: number | null;
    evaluationId: string | null;
    evaluationStatus: EvaluationStatus | null;
    sessionStartsAt: string | null;
    sessionEndsAt: string | null;
}

export interface OpenAssignmentProjectDto {
    projectId: string;
    projectName: string;
    projectImageUrl: string | null;
    forms: OpenAssignmentFormDto[];
}

export interface OpenAssignmentsDto {
    projects: OpenAssignmentProjectDto[];
}

export interface ClaimEvaluationResultDto {
    evaluation: Evaluation;
    /** `false` = o usuário já tinha a avaliação (claim repetido, idempotente). */
    created: boolean;
}
