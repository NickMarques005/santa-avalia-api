import { z } from "zod";
import type { Evaluation } from "@app-types/features/evaluation/evaluation.types";
import type { EvaluationLockReason, EvaluationStatus } from "@domains/evaluations/models/evaluation.model.types";
import type { EvaluationTimerView } from "../utils/evaluationTimer.helper";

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
    /** Bloqueio da avaliação (pausa da gestão, revisão do form, projeto retirado) — o front desativa o "Continuar". */
    lockedAt: string | null;
    lockReason: EvaluationLockReason | null;
    /** Começou depois do fim da sessão — "Concluída com atraso". */
    startedLate: boolean;
    discarded: boolean;
    /** Cronômetro da minha avaliação ("Tempo por avaliação"); `null` sem avaliação ou nunca iniciado. */
    timer: EvaluationTimerView | null;
    sessionStartsAt: string | null;
    sessionEndsAt: string | null;
    /** Outros avaliadores que já concluíram este vínculo: total + os 5 mais recentes (avatares). */
    evaluatedBy: { count: number; members: { id: string; name: string; avatarUrl: string | null }[] };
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

/** PATCH /events/:eventId/open-assignments/closure */
export const openAssignmentClosureSchema = z.object({
    closed: z.boolean(),
    formAssignmentIds: z.array(z.string().regex(/^[a-f\d]{24}$/i)).max(500).optional(),
});

export interface ClaimEvaluationResultDto {
    evaluation: Evaluation;
    /** `false` = o usuário já tinha a avaliação (claim repetido, idempotente). */
    created: boolean;
}
