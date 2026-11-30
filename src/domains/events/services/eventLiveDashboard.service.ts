import { EvaluationsRepository } from "@domains/evaluations/repositories/evaluations.repository";
import { FormAssignmentRepository } from "@domains/formAssignments/repositories/formAssignment.repository";
import { findActiveProjectIdsByEventId } from "@domains/projects/repositories/project.repository";
import { EVALUATION_STATUSES } from "@domains/evaluations/models/evaluation.model.types";
import { EventLiveDashboardStats } from "../dtos/eventLive.dto";
import { loadAvailabilityContext } from "@domains/evaluations/services/availabilityContext.service";
import {
  computeLiveDashboard,
  countOverdueEvaluations,
  findAcceptingOpenAssignments,
  findAwaitingAssignments,
} from "../helpers/eventLive.helper";

/**
 * Contadores do painel do live — compartilhado pelo `GET /live` e pelo `event:progress` (mesma conta nos dois).
 * Módulo próprio, só com repositório + função pura, para o emissor de progresso (chamado de dentro do serviço de
 * avaliações) não puxar o grafo do ciclo de vida.
 */
export const loadLiveDashboard = async (eventId: string): Promise<EventLiveDashboardStats> => {
  const [rows, evaluatorCount, notStarted, assignments, projectIds] = await Promise.all([
    EvaluationsRepository.aggregateStatusByProjectForEvent(eventId),
    EvaluationsRepository.countDistinctEvaluatorsForEvent(eventId),
    EvaluationsRepository.aggregateNotStartedByAssignmentForEvent(eventId),
    FormAssignmentRepository.findRawByEvent(eventId),
    findActiveProjectIdsByEventId(eventId),
  ]);
  const assignmentIds = assignments.map((a) => String(a._id));
  const [windows, withEvaluations, withCompleted] = await Promise.all([
    loadAvailabilityContext(notStarted.map((row) => row.formAssignmentId)),
    EvaluationsRepository.findFormAssignmentIdsWithStatuses(assignmentIds, [...EVALUATION_STATUSES]),
    EvaluationsRepository.findFormAssignmentIdsWithStatuses(
      assignments.filter((a) => a.accessMode === "open").map((a) => String(a._id)),
      ["completed"],
    ),
  ]);
  return computeLiveDashboard(
    rows,
    evaluatorCount,
    countOverdueEvaluations(notStarted, windows, new Date()),
    findAwaitingAssignments(assignments, projectIds, withEvaluations),
    findAcceptingOpenAssignments(assignments, projectIds, withEvaluations, withCompleted),
  );
};
