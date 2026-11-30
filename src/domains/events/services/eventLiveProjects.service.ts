import { Types } from "mongoose";
import formatEntityId from "@utils/helpers/format/formatEntityId.helpers";
import { BadRequestError, NotFoundError } from "@utils/errors";
import { AcademicEvent } from "@app-types/features/event/event.types";
import { EventSession } from "@app-types/features/eventSession/eventSession.types";
import { EvaluationsRepository } from "@domains/evaluations/repositories/evaluations.repository";
import { EventSessionRepository } from "@domains/eventSessions/repositories/eventSession.repository";
import { ProjectSessionAssignmentRepository } from "@domains/eventSessions/repositories/projectSessionAssignment.repository";
import { FormAssignmentRepository } from "@domains/formAssignments/repositories/formAssignment.repository";
import { EventLiveRepository } from "../repositories/eventLive.repository";
import { LiveProjectItem, LiveProjectSessionOption, LiveProjectsPage, LiveProjectsQuery } from "../dtos/eventLiveProjects.dto";
import { toLiveOccurrences } from "../helpers/eventLive.helper";
import {
  LiveProjectRecord,
  buildLiveProjectFacets,
  buildLiveProjectItems,
  filterLiveProjects,
  paginateLiveProjects,
  resolveLiveFilterTargets,
  sortLiveProjects,
  summarizeLiveProjects,
} from "../helpers/eventLiveProjects.helper";
import {
  resolveLiveEvaluationScope,
  toDiscipline,
  toEvaluationSummary,
  toRawFormAssignment,
} from "./eventLiveEvaluations.service";

const str = (value: unknown): string => String(value);

const toProjectRecord = (doc: any): LiveProjectRecord => ({
  id: str(doc._id),
  name: doc.name,
  description: doc.description ?? null,
  imageUrl: doc.image?.url ?? null,
  groupMembers: (doc.groupMembers ?? []).map((member: any) => ({
    id: str(member.id),
    name: member.name,
    avatar: member.avatar ?? null,
    isLeader: member.isLeader === true,
  })),
  disciplineIds: (doc.disciplineIds ?? []).map(str),
});

interface LiveProjectsContext {
  /** Todos os projetos do live já com o agregado — o escopo (Meus/Todos) e os filtros são aplicados depois. */
  items: LiveProjectItem[];
  /** Sessões do evento (cronológicas) como opções do filtro. */
  sessionOptions: LiveProjectSessionOption[];
}

const loadLiveProjectsContext = async (event: AcademicEvent, uid: string): Promise<LiveProjectsContext> => {
  const eventId = event.id;
  const scope = resolveLiveEvaluationScope(event, uid);
  const selfId = (event.members ?? []).find((member) => member.uid === uid)?.id ?? null;

  const [projectDocs, assignmentDocs, sessionAssignments, sessionDocs, evaluationDocs] = await Promise.all([
    EventLiveRepository.findProjects(eventId),
    FormAssignmentRepository.findRawByEvent(eventId),
    ProjectSessionAssignmentRepository.findByEvent(eventId),
    EventSessionRepository.findAllByEventId(eventId),
    EvaluationsRepository.findSummariesByEvent(eventId, { evaluatorId: scope.evaluatorId ?? undefined }),
  ]);

  const projects = projectDocs.map(toProjectRecord);
  const disciplineIds = Array.from(new Set(projects.flatMap((project) => project.disciplineIds)));
  const disciplineDocs = await EventLiveRepository.findDisciplineCards(disciplineIds);

  const items = buildLiveProjectItems({
    projects,
    disciplines: new Map(disciplineDocs.map((doc: any) => [str(doc._id), toDiscipline(doc)])),
    formAssignments: assignmentDocs.map(toRawFormAssignment),
    sessionAssignments: sessionAssignments.map((link: any) => ({
      formAssignmentId: str(link.formAssignmentId),
      eventSessionId: str(link.eventSessionId),
    })),
    evaluations: evaluationDocs.map(toEvaluationSummary),
    currentEvaluatorId: selfId,
    scoped: scope.scoped,
  });

  const sessions = sessionDocs.map(
    (doc) => formatEntityId(doc, { removeV: true, dateToIso: true, deep: true }) as unknown as EventSession,
  );
  const sessionOptions = toLiveOccurrences(sessions, event.period).map((occurrence) => ({
    id: occurrence.id,
    title: occurrence.meta?.title ?? "Sessão",
  }));

  return { items, sessionOptions };
};

/**
 * `GET /events/:id/live/projects` — a aba "Projetos": filtros, ordenação e paginação resolvidos aqui.
 * Todo membro vê TODOS os projetos do evento (Meus/Todos); quem não gerencia só vê o andamento das próprias avaliações —
 * projeto que ele não avalia vem com `evaluationState: null`. O andamento dos demais avaliadores é informação de gestão
 * (mesma regra de `resolveLiveEvaluationScope`).
 */
export const getLiveProjects = async (
  event: AcademicEvent,
  uid: string,
  query: LiveProjectsQuery,
): Promise<LiveProjectsPage> => {
  const context = await loadLiveProjectsContext(event, uid);

  const inScope = query.scope === "all" ? context.items : context.items.filter((project) => project.isAssignedToMe);

  const filtered = sortLiveProjects(
    filterLiveProjects(inScope, {
      search: query.search,
      disciplineId: query.disciplineId,
      sessionIds: query.sessionId,
      projectIds: query.projectId,
      state: query.state,
    }),
    query.sort,
  );

  return {
    items: paginateLiveProjects(filtered, query.page, query.pageSize),
    total: filtered.length,
    summary: summarizeLiveProjects(inScope),
    facets: buildLiveProjectFacets(inScope, context.sessionOptions),
    targets: resolveLiveFilterTargets(
      { sessionIds: query.sessionId, projectIds: query.projectId },
      context.sessionOptions,
      context.items,
    ),
  };
};

/** `GET /events/:id/live/projects/:projectId` — 404 se o projeto não participa do live. Andamento: mesma regra da listagem. */
export const getLiveProject = async (event: AcademicEvent, uid: string, projectId: string): Promise<LiveProjectItem> => {
  if (!Types.ObjectId.isValid(projectId)) throw new BadRequestError("projectId inválido.");

  const context = await loadLiveProjectsContext(event, uid);
  const project = context.items.find((item) => item.id === projectId);
  if (!project) throw new NotFoundError("Projeto não encontrado neste evento.");
  return project;
};
