import { Evaluation } from "@app-types/features/evaluation/evaluation.types";
import { EvaluationStatus } from "@domains/evaluations/models/evaluation.model.types";
import { isAnsweredValue } from "./scoring/scoreCalculator";
import type { EvaluationTimerView } from "./evaluationTimer.helper";

/**
 * O que a room `event:{id}` pode saber de uma avaliação: andamento, nunca conteúdo. A room é aberta a qualquer
 * membro (e, em evento não privado, a quem tem o id), então respostas, comentário, nota e rubricas ficam FORA —
 * o payload completo só vai ao próprio avaliador (`evaluatorSocketRoom`).
 */
export interface EvaluationProgressSummary {
    evaluationId: string;
    /** `null` = avaliador externo (magic link); o nome vem em `externalName` (sem e-mail: a room é ampla). */
    evaluatorId: string | null;
    externalName: string | null;
    projectId: string;
    formAssignmentId: string;
    status: EvaluationStatus;
    /** Quantas perguntas já têm resposta (o total vem do formulário, não daqui). */
    answeredCount: number;
    locked: boolean;
    /** Iniciada depois do fim da sessão do vínculo. */
    startedLate: boolean;
    /** Descartada da consolidação pelo organizador (o motivo nunca sai daqui). */
    discarded: boolean;
    /** Cronômetro do avaliador ("Tempo por avaliação"): só tempo, sem conteúdo. */
    timer: EvaluationTimerView | null;
    updatedAt: string | null;
}

export const toEvaluationProgressSummary = (evaluation: Evaluation): EvaluationProgressSummary => ({
    evaluationId: evaluation.id,
    evaluatorId: evaluation.evaluatorId,
    externalName: evaluation.evaluatorId ? null : (evaluation.external?.name ?? null),
    projectId: evaluation.projectId,
    formAssignmentId: evaluation.formAssignmentId,
    status: evaluation.status,
    answeredCount: (evaluation.answers ?? []).filter((item) => isAnsweredValue(item.answer)).length,
    locked: Boolean(evaluation.lockedAt),
    startedLate: evaluation.startedLate === true,
    discarded: Boolean(evaluation.discarded),
    timer: evaluation.timer ?? null,
    updatedAt: evaluation.updatedAt ?? null,
});

/** Mesma room usada por `notification:new` (`handlers/notification.handler.ts`) — só o dono entra nela. */
export const evaluatorSocketRoom = (evaluatorId: string) => `notifications_${evaluatorId}`;
