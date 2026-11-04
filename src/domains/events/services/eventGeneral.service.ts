import { AcademicEvent } from "@app-types/features/event/event.types";
import { EvaluationsRepository } from "@domains/evaluations/repositories/evaluations.repository";
import { FormAssignmentRepository } from "@domains/formAssignments/repositories/formAssignment.repository";
import { EventGeneralRepository } from "../repositories/eventGeneral.repository";
import {
  EVENT_GENERAL_TREND_WINDOW_DAYS,
  EventGeneralOverview,
  EventGeneralQuery,
  EventGeneralResourceStat,
} from "../dtos/eventGeneral.dto";
import {
  GeneralProjectRecord,
  GeneralTaskRecord,
  buildGeneralProjects,
  buildGeneralTasks,
  computeResourceStat,
} from "../helpers/eventGeneral.helper";
import { toEvaluationSummary, toRawFormAssignment } from "./eventLiveEvaluations.service";
import { isEventClosedStatus } from "@domains/projects/helpers/projectStatus.helper";

const DAY_MS = 24 * 60 * 60 * 1000;

const toStat = ({ total, added }: { total: number; added: number }): EventGeneralResourceStat =>
  computeResourceStat(total, added);

/**
 * `GET /events/:id/general` — dados da aba "Geral" que não existem em nenhum outro endpoint: contagens com variação
 * dos recursos, distribuição de projetos + cobertura de avaliadores e o resumo de tarefas pendentes. Tudo é
 * calculado na leitura (sem cache próprio): são contagens indexadas por evento e a página revalida pelo socket.
 */
export const getEventGeneral = async (event: AcademicEvent, query: EventGeneralQuery): Promise<EventGeneralOverview> => {
  const eventId = event.id;
  const now = new Date();
  const since = new Date(now.getTime() - EVENT_GENERAL_TREND_WINDOW_DAYS * DAY_MS);
  const memberIds = (event.memberIds ?? []).map(String);

  const [
    projects,
    forms,
    disciplines,
    evaluations,
    tasks,
    membersJoined,
    projectDocs,
    assignmentDocs,
    evaluationDocs,
    pendingTasks,
    overdueTasks,
    urgentTasks,
  ] = await Promise.all([
    EventGeneralRepository.countProjects(eventId, since),
    EventGeneralRepository.countForms(eventId, since),
    EventGeneralRepository.countDisciplines(eventId, since),
    EventGeneralRepository.countEvaluations(eventId, since),
    EventGeneralRepository.countTasks(eventId, since),
    EventGeneralRepository.countMembershipsJoinedSince(eventId, memberIds, since),
    EventGeneralRepository.findProjectsForDistribution(eventId),
    FormAssignmentRepository.findRawByEvent(eventId),
    EvaluationsRepository.findSummariesByEvent(eventId),
    EventGeneralRepository.countPendingTasks(eventId),
    EventGeneralRepository.countOverdueTasks(eventId, now),
    EventGeneralRepository.findMostUrgentPendingTasks(eventId, query.tasksLimit),
  ]);

  const projectRecords: GeneralProjectRecord[] = projectDocs.map((doc) => ({
    id: String(doc._id),
    isPublished: doc.isPublished === true,
  }));

  return {
    resources: {
      projects: toStat(projects),
      forms: toStat(forms),
      disciplines: toStat(disciplines),
      evaluations: toStat(evaluations),
      members: computeResourceStat(memberIds.length, membersJoined),
      tasks: toStat(tasks),
    },
    projects: buildGeneralProjects({
      projects: projectRecords,
      formAssignments: assignmentDocs.map(toRawFormAssignment),
      evaluations: evaluationDocs.map(toEvaluationSummary),
      eventClosed: isEventClosedStatus(event.status),
    }),
    tasks: buildGeneralTasks({
      total: tasks.total,
      pending: pendingTasks,
      overdue: overdueTasks,
      items: urgentTasks as unknown as GeneralTaskRecord[],
      now,
    }),
    computedAt: now.toISOString(),
  };
};
