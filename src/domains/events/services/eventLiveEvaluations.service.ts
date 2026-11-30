import { toEvaluationTimerView } from "@domains/evaluations/utils/evaluationTimer.helper";
import { Types } from "mongoose";
import { evaluatorKeyOf, externalEvaluatorNameOf, isInvitedAccountEvaluation } from "@domains/evaluations/utils/evaluatorIdentity.helper";
import formatEntityId from "@utils/helpers/format/formatEntityId.helper";
import { BadRequestError } from "@utils/errors";
import { AcademicEvent } from "@app-types/features/event/event.types";
import { EventSession } from "@app-types/features/eventSession/eventSession.types";
import { EvaluationStatus } from "@domains/evaluations/models/evaluation.model.types";
import { EvaluationsRepository } from "@domains/evaluations/repositories/evaluations.repository";
import { EventSessionRepository } from "@domains/eventSessions/repositories/eventSession.repository";
import { ProjectSessionAssignmentRepository } from "@domains/eventSessions/repositories/projectSessionAssignment.repository";
import { FormAssignmentRepository } from "@domains/formAssignments/repositories/formAssignment.repository";
import { EventLiveRepository } from "../repositories/eventLive.repository";
import {
  LiveActiveEvaluation,
  LiveDisciplineItem,
  LiveEvaluationGroupsResponse,
  LiveEvaluationSummary,
} from "../dtos/eventLiveEvaluations.dto";
import { LIVE_BOARD_UNASSIGNED_SESSION_ID, LiveEvaluationsPage, LiveEvaluationsQuery } from "../dtos/eventLiveEvaluationsBoard.dto";
import { LiveFilterTargets } from "../dtos/eventLiveProjects.dto";
import { canViewAllLiveEvaluations, toLiveOccurrences } from "../helpers/eventLive.helper";
import { resolveLiveFilterTargets } from "../helpers/eventLiveProjects.helper";
import { getScheduledEndAt, getScheduledStartAt, toDate } from "../helpers/eventLifecyclePlan.helper";
import {
  LiveProjectCard,
  LiveRawFormAssignment,
  buildLiveActiveEvaluations,
  buildLiveEvaluationGroups,
} from "../helpers/eventLiveEvaluations.helper";
import { buildLiveEvaluationsPage } from "../helpers/eventLiveEvaluationsBoard.helper";

const iso = (value: unknown): string | null => toDate(value as Date | string | null | undefined)?.toISOString() ?? null;
const str = (value: unknown): string => String(value);

/**
 * Escopo de visibilidade das avaliações no live: quem vê todos os avaliadores (`canViewAllLiveEvaluations`) pode ainda
 * filtrar por um; os demais ficam restritos aos vínculos em que estão (+ abertos com vaga). Nesses vínculos, com
 * "Avaliações anônimas" desligado, também enxergam os colegas (`showPeers`: nome + status, sem nota nem pesos) —
 * quem avalia não é segredo. `requestedEvaluatorId` ("Minhas") desliga os colegas.
 */
export const resolveLiveEvaluationScope = (
  event: AcademicEvent,
  uid: string,
  requestedEvaluatorId?: string | null,
): LiveEvaluationScope => {
  if (canViewAllLiveEvaluations(event, uid)) return { scoped: false, evaluatorId: requestedEvaluatorId ?? null, showPeers: false };

  // Sem vínculo com o evento não casa com nenhum avaliador (a rota já exige membro; isto é só a rede de segurança).
  const self = (event.members ?? []).find((member) => member.uid === uid);
  return {
    scoped: true,
    evaluatorId: self?.id ?? new Types.ObjectId().toString(),
    showPeers: Boolean(self) && !requestedEvaluatorId && event.settings?.evaluation?.anonymous !== true,
  };
};

export interface LiveEvaluationScope {
  scoped: boolean;
  evaluatorId: string | null;
  showPeers: boolean;
}

export const toRawFormAssignment = (doc: any): LiveRawFormAssignment => ({
  id: str(doc._id),
  formId: str(doc.formId),
  projectId: str(doc.projectId),
  eventId: str(doc.eventId),
  gradedEvaluators: (doc.gradedEvaluators ?? []).map((evaluator: any) => ({
    userId: str(evaluator.userId),
    name: evaluator.name,
    avatarUrl: evaluator.avatarUrl ?? null,
    role: str(evaluator.role),
    scheduledAt: iso(evaluator.scheduledAt),
    consolidationWeight: evaluator.consolidationWeight ?? null,
  })),
  accessMode: doc.accessMode,
  openEvaluatorsLimit: doc.openEvaluatorsLimit ?? null,
  openClosedAt: iso(doc.openClosedAt),
  restrictedToSessionPeriod: doc.restrictedToSessionPeriod ?? true,
  relativeWeight: doc.relativeWeight ?? null,
  createdAt: iso(doc.createdAt),
});

export const toEvaluationSummary = (doc: any): LiveEvaluationSummary => ({
  id: str(doc._id),
  contextType: doc.contextType,
  eventId: doc.eventId ? str(doc.eventId) : null,
  formId: str(doc.formId),
  projectId: str(doc.projectId),
  formAssignmentId: str(doc.formAssignmentId),
  evaluatorId: evaluatorKeyOf(doc),
  externalName: externalEvaluatorNameOf(doc),
  invitedName: isInvitedAccountEvaluation(doc) ? (doc.invite?.name ?? "Avaliador convidado") : null,
  status: doc.status,
  scheduledAt: iso(doc.scheduledAt),
  lockedAt: iso(doc.lockedAt),
  lockedById: doc.lockedById ? str(doc.lockedById) : null,
  lockReason: doc.lockedAt ? (doc.lockReason ?? "manual") : null,
  startedLate: doc.startedLate === true,
  discarded: doc.discarded === true,
  timer: toEvaluationTimerView(doc.timer),
  createdAt: iso(doc.createdAt),
  updatedAt: iso(doc.updatedAt),
});

const toProjectCard = (doc: any): LiveProjectCard => ({
  id: str(doc._id),
  name: doc.name,
  imageUrl: doc.image?.url ?? null,
  description: doc.description ?? null,
  groupMembers: (doc.groupMembers ?? []).map((member: any) => ({
    id: str(member.id),
    name: member.name,
    avatar: member.avatar ?? null,
    isLeader: member.isLeader === true,
  })),
  disciplineIds: (doc.disciplineIds ?? []).map(str),
});

export const toDiscipline = (doc: any): LiveDisciplineItem => ({
  id: str(doc._id),
  name: doc.name,
  ...(doc.description ? { description: doc.description } : {}),
  ...(doc.image?.url ? { imageUrl: doc.image.url } : {}),
});

const loadFormTitles = async (assignments: LiveRawFormAssignment[]): Promise<Map<string, string>> => {
  const formIds = Array.from(new Set(assignments.map((assignment) => assignment.formId)));
  const forms = await EventLiveRepository.findFormTitles(formIds);
  return new Map(forms.map((form: any) => [str(form._id), form.title as string]));
};

/** Janela do bucket "sem sessão": o período inteiro do evento (fim já considera a prorrogação). */
const unassignedWindowOf = (event: AcademicEvent): { startsAt: string; endsAt: string } => {
  const fallback = new Date().toISOString();
  return {
    startsAt: getScheduledStartAt(event)?.toISOString() ?? fallback,
    endsAt: getScheduledEndAt(event)?.toISOString() ?? fallback,
  };
};

/** Hierarquia sessão → projeto → vínculo → avaliador já com o escopo de visibilidade resolvido (usada também pelos alertas). */
export const loadLiveEvaluationGroups = async (
  event: AcademicEvent,
  scope: { scoped: boolean; evaluatorId: string | null; showPeers?: boolean },
  projectId: string | null,
  now: Date = new Date(),
  includeAcceptingOpen = false,
): Promise<LiveEvaluationGroupsResponse> => {
  const eventId = event.id;
  // Com colegas visíveis o recorte por avaliador é feito no helper (vínculo a vínculo), não na consulta.
  // Descartadas entram (concluídas, marcadas): sem elas a linha do avaliador ficava sem avaliação e parecia "Agendada".
  const evaluationFilter = { includeDiscarded: true, ...(scope.showPeers ? {} : { evaluatorId: scope.evaluatorId ?? undefined }) };
  const [assignmentDocs, sessionAssignments, sessionDocs, projectDocs, evaluationDocs] = await Promise.all([
    FormAssignmentRepository.findRawByEvent(eventId),
    ProjectSessionAssignmentRepository.findByEvent(eventId),
    EventSessionRepository.findAllByEventId(eventId),
    EventLiveRepository.findProjectCards(eventId),
    EvaluationsRepository.findSummariesByEvent(eventId, evaluationFilter),
  ]);

  const formAssignments = assignmentDocs.map(toRawFormAssignment);
  const projects = new Map(projectDocs.map((doc) => [str(doc._id), toProjectCard(doc)]));
  const disciplineIds = Array.from(new Set(Array.from(projects.values()).flatMap((project) => project.disciplineIds)));
  const [disciplineDocs, formTitles] = await Promise.all([
    EventLiveRepository.findDisciplineCards(disciplineIds),
    loadFormTitles(formAssignments),
  ]);

  return buildLiveEvaluationGroups({
    now,
    sessions: sessionDocs.map((doc) => formatEntityId(doc, { removeV: true, dateToIso: true, deep: true }) as unknown as EventSession),
    sessionAssignments: sessionAssignments.map((link: any) => ({
      formAssignmentId: str(link.formAssignmentId),
      eventSessionId: str(link.eventSessionId),
    })),
    formAssignments,
    projects,
    disciplines: new Map(disciplineDocs.map((doc: any) => [str(doc._id), toDiscipline(doc)])),
    formTitles,
    evaluations: evaluationDocs.map(toEvaluationSummary),
    period: event.period,
    unassignedWindow: unassignedWindowOf(event),
    evaluatorId: scope.evaluatorId,
    includeAcceptingOpen,
    projectId,
    scoped: scope.scoped,
    showPeers: scope.showPeers ?? false,
  });
};

const assertObjectId = (value: string | null | undefined, label: string) => {
  if (value && !Types.ObjectId.isValid(value)) throw new BadRequestError(`${label} inválido.`);
};

/**
 * `GET /events/:id/live/evaluation-groups` — sessão → projeto → vínculo → avaliador, mais o bucket "sem sessão".
 * `requestedEvaluatorId` só é respeitado para quem vê todos; os demais ficam sempre restritos às próprias avaliações.
 */
export const getLiveEvaluationGroups = async (
  event: AcademicEvent,
  uid: string,
  requestedEvaluatorId?: string | null,
): Promise<LiveEvaluationGroupsResponse> => {
  assertObjectId(requestedEvaluatorId, "evaluatorId");
  return loadLiveEvaluationGroups(event, resolveLiveEvaluationScope(event, uid, requestedEvaluatorId), null);
};

// Nomes dos ids filtrados no evento inteiro: a hierarquia do board é recortada pelo escopo de quem vê, então uma sessão
// sem avaliação dele (ou um projeto alheio) ficaria sem rótulo. Só consulta quando há id pedido.
const loadLiveFilterTargets = async (event: AcademicEvent, sessionIds?: string[], projectIds?: string[]): Promise<LiveFilterTargets> => {
  const [sessionDocs, projectDocs] = await Promise.all([
    sessionIds?.length ? EventSessionRepository.findAllByEventId(event.id) : [],
    projectIds?.length ? EventLiveRepository.findProjectCards(event.id) : [],
  ]);
  const sessions = toLiveOccurrences(
    sessionDocs.map((doc) => formatEntityId(doc, { removeV: true, dateToIso: true, deep: true }) as unknown as EventSession),
    event.period,
  ).map((occurrence) => ({ id: occurrence.id, title: occurrence.meta?.title ?? "Sessão" }));
  sessions.push({ id: LIVE_BOARD_UNASSIGNED_SESSION_ID, title: "Horário livre" });
  return resolveLiveFilterTargets(
    { sessionIds, projectIds },
    sessions,
    projectDocs.map((doc: any) => ({ id: str(doc._id), name: doc.name })),
  );
};

/**
 * `GET /events/:id/live/evaluations` — a aba "Avaliações": busca, filtros e paginação por avaliação resolvidos aqui.
 * Quem não gerencia só enxerga as próprias avaliações (`scope=all` vira `mine`; `canViewAll` avisa o front).
 * `asOf` (devolvido na 1ª página) congela o relógio entre as páginas: sem ele, uma sessão que termina no meio da
 * leitura mudaria de seção e a fatia seguinte repetiria ou pularia linhas.
 */
export const getLiveEvaluations = async (
  event: AcademicEvent,
  uid: string,
  query: LiveEvaluationsQuery,
): Promise<LiveEvaluationsPage> => {
  const selfId = (event.members ?? []).find((member) => member.uid === uid)?.id ?? null;
  const scope = resolveLiveEvaluationScope(event, uid, query.scope === "mine" ? selfId : null);

  const requested = query.asOf ? new Date(query.asOf) : null;
  const now = requested && requested.getTime() <= Date.now() ? requested : new Date();

  // Quem não gerencia vê as próprias + os vínculos abertos com vaga (pode pegar); `scope=mine` é só o que é dele.
  const [response, targets] = await Promise.all([
    loadLiveEvaluationGroups(event, scope, null, now, query.scope !== "mine"),
    loadLiveFilterTargets(event, query.sessionId, query.projectId),
  ]);
  return {
    ...buildLiveEvaluationsPage({
      response,
      filters: { search: query.search, status: query.status, disciplineId: query.disciplineId, sessionIds: query.sessionId, projectIds: query.projectId, evaluationId: query.evaluationId },
      page: query.page,
      pageSize: query.pageSize,
      asOf: now,
      canViewAll: !scope.scoped,
    }),
    targets,
  };
};

/**
 * `GET /events/:id/live/projects/:projectId/sessions` — as sessões em que o projeto tem vínculo (cada uma só com
 * os vínculos DESTE projeto) + o bucket "sem sessão" dele. Mesmas regras de visibilidade das demais listagens.
 */
export const getLiveProjectSessions = async (
  event: AcademicEvent,
  uid: string,
  projectId: string,
): Promise<LiveEvaluationGroupsResponse> => {
  assertObjectId(projectId, "projectId");
  return loadLiveEvaluationGroups(event, resolveLiveEvaluationScope(event, uid), projectId, new Date(), true);
};

/** `GET /events/:id/live/active-evaluations` — quem está avaliando o quê agora (só `in_progress`), mais recente primeiro. */
export const getLiveActiveEvaluations = async (
  event: AcademicEvent,
  uid: string,
  opts: { limit?: number } = {},
): Promise<LiveActiveEvaluation[]> => {
  const eventId = event.id;
  const scope = resolveLiveEvaluationScope(event, uid);
  const statuses: EvaluationStatus[] = ["in_progress"];

  const [assignmentDocs, projectDocs, evaluationDocs] = await Promise.all([
    FormAssignmentRepository.findRawByEvent(eventId),
    EventLiveRepository.findProjectCards(eventId),
    EvaluationsRepository.findSummariesByEvent(eventId, { evaluatorId: scope.evaluatorId ?? undefined, statuses }),
  ]);

  const formAssignments = assignmentDocs.map(toRawFormAssignment);
  return buildLiveActiveEvaluations({
    evaluations: evaluationDocs.map(toEvaluationSummary),
    formAssignments,
    projects: new Map(projectDocs.map((doc) => [str(doc._id), toProjectCard(doc)])),
    formTitles: await loadFormTitles(formAssignments),
    limit: opts.limit,
  });
};
