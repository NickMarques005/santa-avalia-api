import { ProjectStatus } from "@app-types/features/project/project.types";
import { AcademicEventModel } from "@domains/events/models/event.model";
import { tallyProjectEvaluations } from "@domains/events/helpers/eventLiveProjects.helper";
import { latestEvaluationByKey, LiveRawFormAssignment } from "@domains/events/helpers/eventLiveEvaluations.helper";
import { toEvaluationSummary, toRawFormAssignment } from "@domains/events/services/eventLiveEvaluations.service";
import { EvaluationsRepository } from "@domains/evaluations/repositories/evaluations.repository";
import { FormAssignmentRepository } from "@domains/formAssignments/repositories/formAssignment.repository";
import { isEventClosedStatus, resolveProjectStatus } from "../helpers/projectStatus.helper";

/**
 * Prepara a leitura da situação (`ProjectStatus`) dos projetos de um evento: carrega vínculos e avaliações do evento
 * uma única vez e devolve um resolvedor por projeto, para listagens não fazerem uma consulta por item.
 */
export const loadProjectStatusResolver = async (eventId: string): Promise<(projectId: string) => ProjectStatus> => {
  const [event, assignmentDocs, evaluationDocs] = await Promise.all([
    AcademicEventModel.findById(eventId).select("status").lean().exec(),
    FormAssignmentRepository.findRawByEvent(eventId),
    EvaluationsRepository.findSummariesByEvent(eventId),
  ]);

  const eventClosed = isEventClosedStatus(event?.status);
  const latest = latestEvaluationByKey(evaluationDocs.map(toEvaluationSummary));

  const assignmentsByProject = new Map<string, LiveRawFormAssignment[]>();
  for (const doc of assignmentDocs) {
    const assignment = toRawFormAssignment(doc);
    const list = assignmentsByProject.get(assignment.projectId) ?? [];
    list.push(assignment);
    assignmentsByProject.set(assignment.projectId, list);
  }

  return (projectId) =>
    resolveProjectStatus(tallyProjectEvaluations(assignmentsByProject.get(projectId) ?? [], latest), eventClosed);
};
