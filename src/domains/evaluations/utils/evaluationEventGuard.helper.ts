export interface EvaluationEventState {
    status?: string | null;
    isArchived?: boolean | null;
}

export interface EvaluationEventBlock {
    code: "EVENT_ALREADY_FINISHED" | "EVENT_ARCHIVED" | "EVENT_NOT_IN_PROGRESS";
    message: string;
}

/**
 * Guarda do evento sobre autosave/submit e sobre as ações de gestão de avaliação (lock/unlock/no-show): só um
 * evento `in_progress` aceita. Avaliações só nascem no início do evento, então `draft`/`upcoming` com avaliação
 * editável é estado anômalo — barrar é o seguro (Fase 4a-1; a 3a só barrava encerrado/cancelado/arquivado).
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
    if (event.status !== "in_progress") {
        return { code: "EVENT_NOT_IN_PROGRESS", message: "O evento não está em andamento — as avaliações só ficam disponíveis enquanto ele acontece." };
    }
    return null;
};

/**
 * Guarda do evento sobre descartar/restaurar: além de `in_progress`, aceita evento `completed` — o descarte é
 * justamente a correção que o organizador faz olhando o resultado. (O corte "ranking congelado" é da Fase 5.)
 * Cancelado, arquivado e não iniciado seguem barrados.
 */
export const getEvaluationDiscardEventBlock = (event: EvaluationEventState): EvaluationEventBlock | null =>
    getEvaluationEventBlock(event.status === "completed" ? { ...event, status: "in_progress" } : event);
