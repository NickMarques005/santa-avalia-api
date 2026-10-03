import { EVALUATION_TERMINAL_STATUSES, type EvaluationStatus } from "@app-types/models/evaluation.model.types";

/**
 * Transições de gestão da avaliação (Fase 4a-3) — decisão PURA sobre o estado atual, sem Mongo. A guarda de evento
 * (só `in_progress` aceita gestão) é checada à parte, antes. Os serviços aplicam o que estas funções decidem.
 */
export interface EvaluationTransitionState {
    status: EvaluationStatus;
    lockedAt?: Date | string | null;
    discarded?: boolean | null;
}

export type TransitionBlockCode =
    | "EVALUATION_ALREADY_TERMINAL"
    | "EVALUATION_ALREADY_LOCKED"
    | "EVALUATION_NOT_LOCKED"
    | "EVALUATION_NOT_REOPENABLE"
    | "EVALUATION_DISCARDED"
    | "EVALUATION_NOT_DISCARDABLE"
    | "EVALUATION_ALREADY_DISCARDED"
    | "EVALUATION_NOT_DISCARDED";

export interface TransitionBlock {
    ok: false;
    code: TransitionBlockCode;
    message: string;
}

const isTerminal = (status: EvaluationStatus) => EVALUATION_TERMINAL_STATUSES.includes(status);

const TERMINAL_BLOCK: TransitionBlock = {
    ok: false,
    code: "EVALUATION_ALREADY_TERMINAL",
    message: "Esta avaliação já foi encerrada (enviada, ausente ou não avaliada).",
};

/** Bloqueio manual: só faz sentido numa avaliação ainda em aberto e ainda não bloqueada. */
export const decideLock = (evaluation: EvaluationTransitionState): { ok: true } | TransitionBlock => {
    if (isTerminal(evaluation.status)) return TERMINAL_BLOCK;
    if (evaluation.lockedAt) {
        return { ok: false, code: "EVALUATION_ALREADY_LOCKED", message: "Esta avaliação já está bloqueada." };
    }
    return { ok: true };
};

/** Marcar ausência: só em avaliação ainda não terminal (o bloqueio manual não impede). */
export const decideNoShow = (evaluation: EvaluationTransitionState): { ok: true } | TransitionBlock => {
    if (isTerminal(evaluation.status)) return TERMINAL_BLOCK;
    return { ok: true };
};

/**
 * Descartar da consolidação: só avaliação ENVIADA (`completed`) — é a única que entra em média/ranking, logo a única
 * que faz sentido excluir. Descartar de novo é um erro (mostra que a tela está defasada), não um no-op.
 */
export const decideDiscard = (evaluation: EvaluationTransitionState): { ok: true } | TransitionBlock => {
    if (evaluation.discarded) {
        return { ok: false, code: "EVALUATION_ALREADY_DISCARDED", message: "Esta avaliação já está descartada." };
    }
    if (evaluation.status !== "completed") {
        return {
            ok: false,
            code: "EVALUATION_NOT_DISCARDABLE",
            message: "Só avaliações já enviadas podem ser descartadas da consolidação.",
        };
    }
    return { ok: true };
};

export const decideRestore = (evaluation: EvaluationTransitionState): { ok: true } | TransitionBlock => {
    if (!evaluation.discarded) {
        return { ok: false, code: "EVALUATION_NOT_DISCARDED", message: "Esta avaliação não está descartada." };
    }
    return { ok: true };
};

/**
 * Desbloquear/reabrir. `reopenTo` = novo status quando a avaliação estava encerrada pelo avaliador:
 *  - `completed` ⇒ `in_progress` (o avaliador volta a editar; a nota é limpa até um novo envio);
 *  - `no_show` ⇒ `available` (a janela de sessão volta a decidir, na leitura, se é `available` ou `scheduled`);
 *  - `not_evaluated` ⇒ bloqueado: é o fechamento do evento; reabrir depois do encerramento é a Fase 5 ("revised").
 * Sem `reopenTo` (`null`) só se remove o bloqueio manual. Descartada não reabre: restaure antes.
 */
export const decideUnlock = (evaluation: EvaluationTransitionState): { ok: true; reopenTo: EvaluationStatus | null } | TransitionBlock => {
    if (evaluation.discarded) {
        return { ok: false, code: "EVALUATION_DISCARDED", message: "Esta avaliação está descartada — restaure-a antes de desbloquear ou reabrir." };
    }
    if (evaluation.status === "not_evaluated") {
        return {
            ok: false,
            code: "EVALUATION_NOT_REOPENABLE",
            message: "O prazo desta avaliação terminou sem envio — ela não pode ser reaberta.",
        };
    }
    if (evaluation.status === "completed") return { ok: true, reopenTo: "in_progress" };
    if (evaluation.status === "no_show") return { ok: true, reopenTo: "available" };
    if (evaluation.lockedAt) return { ok: true, reopenTo: null };
    return { ok: false, code: "EVALUATION_NOT_LOCKED", message: "Esta avaliação não está bloqueada nem encerrada — não há o que desbloquear." };
};
