import { isEventFinished } from "@app-types/features/event/event.structure.types";
import { ProjectStatus } from "@app-types/features/project/project.types";
import { ProjectEvaluationTally } from "@domains/events/helpers/eventLiveProjects.helper";

/** Evento que já não recebe avaliações: encerrado ou cancelado. */
export const isEventClosedStatus = (status: string | null | undefined): boolean =>
  isEventFinished(status) || status === "cancelled";

/**
 * Situação do projeto a partir do agregado das avaliações dele (cada avaliador de cada vínculo conta como 1).
 *
 * Com o evento aberto o projeto só avança: `scheduled` (nada iniciado) → `in_progress` (alguma iniciada ou concluída)
 * → `evaluated` (todas concluídas). Depois do encerramento o resultado é definitivo — `evaluated` (todas
 * concluídas), `incomplete` (só parte foi concluída) ou `not_evaluated` (nenhuma, inclusive projeto sem avaliador).
 * Ausência / não avaliado finalizam a avaliação sem nota: com ao menos uma nota e nada pendente o projeto está
 * avaliado; só com ausências fica `not_evaluated` (não há nota).
 */
export const resolveProjectStatus = (tally: ProjectEvaluationTally, eventClosed: boolean): ProjectStatus => {
  const { totalEvaluations, completedEvaluations, gradedEvaluations, hasOngoing } = tally;
  const allDone = totalEvaluations > 0 && completedEvaluations === totalEvaluations;

  if (allDone) return gradedEvaluations > 0 ? "evaluated" : "not_evaluated";
  if (eventClosed) return gradedEvaluations > 0 ? "incomplete" : "not_evaluated";
  return completedEvaluations > 0 || hasOngoing ? "in_progress" : "scheduled";
};
