export interface EvaluationEventState {
    status?: string | null;
    isArchived?: boolean | null;
}

export interface EvaluationEventBlock {
    code: "EVENT_ALREADY_FINISHED" | "EVENT_ARCHIVED";
    message: string;
}

/**
 * Guarda MÍNIMA do evento sobre autosave/submit (Fase 3a): evento encerrado, cancelado ou arquivado não aceita
 * mais edição. Evento `upcoming` segue permitido de propósito — pausar/janela por status é a Fase 4a.
 * Encerrado/cancelado vem antes de arquivado: um evento arquivado costuma já ter terminado e a mensagem útil
 * é "encerrado". `null` = pode editar.
 */
export const getEvaluationEventBlock = (event: EvaluationEventState): EvaluationEventBlock | null => {
    if (event.status === "completed") {
        return { code: "EVENT_ALREADY_FINISHED", message: "O evento foi encerrado — não é mais possível editar ou enviar avaliações." };
    }
    if (event.status === "cancelled") {
        return { code: "EVENT_ALREADY_FINISHED", message: "O evento foi cancelado — não é mais possível editar ou enviar avaliações." };
    }
    if (event.isArchived) {
        return { code: "EVENT_ARCHIVED", message: "Evento arquivado — desarquive para editar ou enviar avaliações." };
    }
    return null;
};
