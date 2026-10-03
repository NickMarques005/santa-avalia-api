import { EvaluationsRepository } from "../repositories/evaluations.repository";
import { FormAssignmentRepository } from "@domains/formAssignments/repositories/formAssignment.repository";
import { scheduleEventProgress } from "@domains/events/services/eventProgress.service";
import { EVALUATION_PENDING_STATUSES } from "@app-types/models/evaluation.model.types";

export interface EvaluatorRemovalResult {
    /** Avaliações que ainda não tinham começado e foram apagadas. */
    deletedPending: number;
    /** Avaliações em andamento que viraram `not_evaluated` (respostas preservadas). */
    closedInProgress: number;
    /** Vínculos de que o usuário saiu de `gradedEvaluators`. */
    pulledAssignments: number;
}

/**
 * O usuário saiu (ou foi removido) do evento — fecha o que era dele (Fase 4a-5), idempotente:
 *  - avaliações `scheduled`/`available` são apagadas (nada a perder);
 *  - avaliações `in_progress` viram `not_evaluated` (terminal; as respostas ficam para auditoria);
 *  - avaliações `completed` ficam — o envio continua valendo (a consolidação decide, via `discarded`);
 *  - sai de `gradedEvaluators`, EXCETO nos vínculos em que tem avaliação concluída válida: ali a entrada guarda o
 *    peso (`consolidationWeight`) dessa nota e some só quando ela for descartada.
 * Best-effort: a remoção do membro já foi persistida; falha aqui é registrada e NÃO derruba a remoção. As guardas de
 * edição (membro do evento) e a materialização (elegibilidade) impedem o estrago mesmo se esta limpeza falhar.
 */
export const releaseEvaluationsOfRemovedEvaluator = async (eventId: string, userId: string): Promise<EvaluatorRemovalResult | null> => {
    try {
        const deletedPending = await EvaluationsRepository.deletePendingByEvaluatorForEvent(eventId, userId, EVALUATION_PENDING_STATUSES);
        const closedInProgress = await EvaluationsRepository.closeInProgressByEvaluatorForEvent(eventId, userId);

        const assignmentIds = await FormAssignmentRepository.findIdsByEvaluator(eventId, userId);
        const withValidCompleted = await EvaluationsRepository.findFormAssignmentIdsWithStatuses(assignmentIds, ["completed"]);
        const pulledAssignments = await FormAssignmentRepository.pullEvaluator(
            assignmentIds.filter((id) => !withValidCompleted.has(id)),
            userId,
        );

        if (deletedPending > 0 || closedInProgress > 0) scheduleEventProgress(eventId);
        return { deletedPending, closedInProgress, pulledAssignments };
    } catch (err) {
        console.error("(evaluatorRemoval) Falha ao liberar as avaliações de quem saiu do evento:", err);
        return null;
    }
};
