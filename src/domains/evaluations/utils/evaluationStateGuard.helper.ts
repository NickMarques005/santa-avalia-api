import { EVALUATION_TERMINAL_STATUSES, type EvaluationStatus } from "@app-types/models/evaluation.model.types";

export interface EvaluationEditState {
    status: EvaluationStatus;
    discarded?: boolean | null;
}

export interface EvaluationEditBlock {
    code: "EVALUATION_NOT_EDITABLE" | "EVALUATION_DISCARDED";
    message: string;
}

const TERMINAL_MESSAGE: Partial<Record<EvaluationStatus, string>> = {
    completed: "Esta avaliação já foi enviada. Peça a um organizador para reabri-la se precisar corrigir algo.",
    no_show: "Você foi marcado como ausente nesta avaliação — ela não aceita mais respostas.",
    not_evaluated: "O prazo desta avaliação terminou sem envio — ela não aceita mais respostas.",
};

/**
 * Guarda de ESTADO da avaliação sobre autosave/submit (Fase 4a-1): avaliação em status terminal ou descartada
 * é imutável para o avaliador — reabrir é uma ação do organizador (`unlock`), que devolve o status para
 * `in_progress`. Vem depois da guarda de evento (a causa real de "evento encerrado" é mais útil) e antes do
 * bloqueio manual. `null` = o estado permite editar.
 */
export const getEvaluationEditBlock = (evaluation: EvaluationEditState): EvaluationEditBlock | null => {
    if (evaluation.discarded) {
        return { code: "EVALUATION_DISCARDED", message: "Esta avaliação foi descartada pela organização e não aceita mais edição." };
    }
    if (EVALUATION_TERMINAL_STATUSES.includes(evaluation.status)) {
        return {
            code: "EVALUATION_NOT_EDITABLE",
            message: TERMINAL_MESSAGE[evaluation.status] ?? "Esta avaliação não aceita mais edição.",
        };
    }
    return null;
};
