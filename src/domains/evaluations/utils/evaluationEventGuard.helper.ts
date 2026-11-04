import { isEventFinished } from "@app-types/features/event/event.structure.types";
export interface EvaluationEventState {
    status?: string | null;
    isArchived?: boolean | null;
    /** Resultados publicados (Fase 6) — `lifecycle.resultsPublishedAt` do evento. Só barra descartar/restaurar. */
    resultsPublishedAt?: Date | string | null;
}

export interface EvaluationEventBlock {
    code: "EVENT_ALREADY_FINISHED" | "EVENT_ARCHIVED" | "EVENT_NOT_IN_PROGRESS" | "RESULTS_PUBLISHED";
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
    if (isEventFinished(event.status)) {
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
 * Guarda do evento sobre descartar/restaurar: além de `in_progress`, aceita evento encerrado (`closed`/`completed`) — o descarte é
 * justamente a correção que o organizador faz olhando o resultado. Fase 5 (D5.3): o congelamento NÃO barra o
 * descarte — a nota que mudar depois dele fica marcada como "revisada" (`revisedAt`/`revision` em `Project_Results`).
 * Fase 6 (D6.3): com os resultados PUBLICADOS o descarte/restauração é barrado (`RESULTS_PUBLISHED`) — o número público
 * não pode mudar em silêncio; para revisar, retire a publicação. Cancelado, arquivado e não iniciado seguem barrados.
 */
export const getEvaluationDiscardEventBlock = (event: EvaluationEventState): EvaluationEventBlock | null => {
    const base = getEvaluationEventBlock(isEventFinished(event.status) ? { ...event, status: "in_progress" } : event);
    if (base) return base;
    if (isEventFinished(event.status) && event.resultsPublishedAt) {
        return {
            code: "RESULTS_PUBLISHED",
            message: "Os resultados deste evento estão publicados — retire a publicação para descartar ou restaurar avaliações.",
        };
    }
    return null;
};
