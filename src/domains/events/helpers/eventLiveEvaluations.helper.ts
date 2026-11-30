import { EventPeriod } from "@app-types/features/period/period.types";
import { EXTERNAL_KEY_PREFIX } from "@domains/evaluations/utils/evaluatorIdentity.helper";
import { isOpenAssignmentAccepting } from "./eventLive.helper";
import { EventSession } from "@app-types/features/eventSession/eventSession.types";
import { EvaluationStatus } from "@domains/evaluations/models/evaluation.model.types";
import { getEventSessionStatus } from "@domains/eventSessions/helpers/sessionStatus.helper";
import { SessionWindow, deriveEvaluationStatus, evaluateAvailability } from "@domains/evaluations/utils/evaluationAvailability.helper";
import {
  LiveActiveEvaluation,
  LiveAssignedEvaluator,
  LiveDisciplineItem,
  LiveEvaluationGroup,
  LiveEvaluationGroupsResponse,
  LiveEvaluationSummary,
  LiveEvaluatorRow,
  LiveFormAssignmentGroup,
  LiveFormAssignmentInfo,
  LiveProjectGroup,
  LiveTemporalState,
} from "../dtos/eventLiveEvaluations.dto";
import type { LiveProjectGroupMember } from "../dtos/eventLiveProjects.dto";
import { toLiveOccurrence } from "./eventLive.helper";

export const UNASSIGNED_GROUP_ID = "unassigned";

export interface LiveRawFormAssignment {
  id: string;
  formId: string;
  projectId: string;
  eventId: string;
  gradedEvaluators: {
    userId: string;
    name: string;
    avatarUrl?: string | null;
    role: string;
    scheduledAt?: string | null;
    consolidationWeight?: number | null;
  }[];
  accessMode: "restricted" | "open";
  openEvaluatorsLimit?: number | null;
  openClosedAt?: string | null;
  restrictedToSessionPeriod: boolean;
  relativeWeight?: number | null;
  createdAt?: string | null;
}

export interface LiveProjectCard {
  id: string;
  name: string;
  imageUrl: string | null;
  description: string | null;
  groupMembers: LiveProjectGroupMember[];
  disciplineIds: string[];
}

/** "Mais precisa de atenção" → "menos" — resolve o status agregado de um vínculo com vários avaliadores. */
const STATUS_PRIORITY: EvaluationStatus[] = ["in_progress", "available", "overdue", "scheduled", "not_evaluated", "no_show", "completed"];

export const pickAggregateStatus = (statuses: EvaluationStatus[]): EvaluationStatus => {
  if (statuses.length === 0) return "scheduled";
  return statuses.reduce((best, status) => (STATUS_PRIORITY.indexOf(status) < STATUS_PRIORITY.indexOf(best) ? status : best));
};

export const toTemporalState = (startsAt: string, endsAt: string, now: Date): LiveTemporalState => {
  const status = getEventSessionStatus(startsAt, endsAt, now);
  return status === "ongoing" ? "active" : status === "ended" ? "ended" : "future";
};

/**
 * Status para exibição: `scheduled`/`available` são recalculados pelo relógio × janela da sessão do vínculo (plano 2.D —
 * nenhum job muda status por sessão); os demais são fatos já gravados. Vínculo sem sessão não tem janela → aberto.
 */
export const withDerivedStatus = (
  evaluation: LiveEvaluationSummary,
  restrictedToSessionPeriod: boolean,
  window: SessionWindow | null,
  now: Date,
): LiveEvaluationSummary => {
  const status = deriveEvaluationStatus(evaluation.status, evaluateAvailability(restrictedToSessionPeriod, window, now));
  return status === evaluation.status ? evaluation : { ...evaluation, status };
};

/** Avaliação por vínculo × avaliador (chave `formAssignmentId:evaluatorId`). */
export const evaluationByKey = <T extends Pick<LiveEvaluationSummary, "formAssignmentId" | "evaluatorId">>(
  evaluations: T[],
): Map<string, T> =>
  new Map(evaluations.map((evaluation) => [`${evaluation.formAssignmentId}:${evaluation.evaluatorId}`, evaluation]));

export interface LiveGroupsInput {
  now: Date;
  sessions: EventSession[];
  sessionAssignments: { formAssignmentId: string; eventSessionId: string }[];
  formAssignments: LiveRawFormAssignment[];
  /** Só projetos que participam do live (publicados, não apagados/arquivados). */
  projects: Map<string, LiveProjectCard>;
  disciplines: Map<string, LiveDisciplineItem>;
  formTitles: Map<string, string>;
  evaluations: LiveEvaluationSummary[];
  /** Período do evento, para herdar o meta/fuso do slot nas ocorrências. */
  period?: EventPeriod | null;
  /** Janela do bucket "sem sessão" — o período inteiro do evento. */
  unassignedWindow: { startsAt: string; endsAt: string };
  /** Mostra só as linhas deste avaliador (“minhas avaliações” e visão de quem não gerencia). */
  evaluatorId?: string | null;
  /**
   * Com `evaluatorId`: mantém também os vínculos abertos que ainda aceitam avaliador novo, mesmo sem linha deste
   * avaliador — no aberto qualquer um com `canGrade` pode pegar vaga enquanto houver. "Minhas" não liga (tem seção própria).
   */
  includeAcceptingOpen?: boolean;
  /** Restringe a um projeto (detalhe do projeto). */
  projectId?: string | null;
  /** Visão restrita: sem pesos de consolidação/relativo (configuração) e sem a lista dos demais avaliadores. */
  scoped: boolean;
  /**
   * Com `evaluatorId`: os vínculos continuam sendo só os do avaliador (+ abertos com vaga), mas dentro deles vêm as
   * linhas dos colegas também ("Avaliações anônimas" desligado). Exige `evaluations` sem filtro por avaliador.
   */
  showPeers?: boolean;
}

const toAssignedEvaluator = (
  evaluator: LiveRawFormAssignment["gradedEvaluators"][number],
  scoped: boolean,
): LiveAssignedEvaluator => ({
  userId: evaluator.userId,
  name: evaluator.name,
  ...(evaluator.avatarUrl ? { avatarUrl: evaluator.avatarUrl } : {}),
  role: evaluator.role,
  scheduledAt: evaluator.scheduledAt ?? null,
  ...(scoped ? {} : { consolidationWeight: evaluator.consolidationWeight ?? null }),
});

/**
 * Hierarquia do live: sessão → projeto → vínculo form×projeto → avaliador (+ avaliação). A sessão não possui
 * projetos: eles são derivados dos vínculos designados a ela. Vínculos sem designação vão para o bucket
 * "sem sessão". Função pura — toda leitura de Mongo acontece antes, no serviço.
 */
export const buildLiveEvaluationGroups = (input: LiveGroupsInput): LiveEvaluationGroupsResponse => {
  const { now, evaluatorId, projectId, scoped } = input;
  const filtering = Boolean(evaluatorId || projectId);
  const byKey = evaluationByKey(input.evaluations);

  const sessionsById = new Map(input.sessions.map((session) => [session.id, session]));
  const windowOf = (assignmentId: string): SessionWindow | null => {
    const sessionId = input.sessionAssignments.find((link) => link.formAssignmentId === assignmentId)?.eventSessionId;
    const session = sessionId ? sessionsById.get(sessionId) : undefined;
    return session ? { startsAt: new Date(session.startsAt), endsAt: new Date(session.endsAt) } : null;
  };

  const buildAssignmentGroup = (assignment: LiveRawFormAssignment): LiveFormAssignmentGroup | null => {
    const mine = assignment.gradedEvaluators.filter((evaluator) => !evaluatorId || evaluator.userId === evaluatorId);
    if (evaluatorId && mine.length === 0 && !(input.includeAcceptingOpen && isOpenAssignmentAccepting(assignment))) return null;
    const showAll = !evaluatorId || input.showPeers === true;
    const visible = showAll ? assignment.gradedEvaluators : mine;

    const window = windowOf(assignment.id);
    const memberRows: LiveEvaluatorRow[] = visible.map((evaluator) => {
      const persisted = byKey.get(`${assignment.id}:${evaluator.userId}`);
      return {
        evaluator: toAssignedEvaluator(evaluator, scoped),
        evaluation: persisted ? withDerivedStatus(persisted, assignment.restrictedToSessionPeriod, window, now) : null,
      };
    });
    // Avaliador externo (magic link) e quem avaliou por convite com conta não estão em gradedEvaluators: entram como
    // linha extra, só na visão completa e sem janela de sessão (sem horário — nunca ficam "atrasados"). Convidado que
    // depois virou designado do vínculo já aparece na linha dele (a avaliação é a mesma).
    const listed = new Set(assignment.gradedEvaluators.map((evaluator) => evaluator.userId));
    const externalRows: LiveEvaluatorRow[] = !showAll
      ? []
      : input.evaluations
          .filter(
            (evaluation) =>
              evaluation.formAssignmentId === assignment.id &&
              (evaluation.evaluatorId.startsWith(EXTERNAL_KEY_PREFIX) || (!!evaluation.invitedName && !listed.has(evaluation.evaluatorId))),
          )
          .map((evaluation) => ({
            evaluator: evaluation.invitedName
              ? { userId: evaluation.evaluatorId, name: evaluation.invitedName, role: "invited", scheduledAt: null, isInvited: true }
              : { userId: evaluation.evaluatorId, name: evaluation.externalName ?? "Avaliador externo", role: "external", scheduledAt: null, isExternal: true },
            evaluation,
          }));
    const evaluators = [...memberRows, ...externalRows];

    const formAssignment: LiveFormAssignmentInfo = {
      id: assignment.id,
      formId: assignment.formId,
      projectId: assignment.projectId,
      eventId: assignment.eventId,
      gradedEvaluators: memberRows.map((row) => row.evaluator),
      accessMode: assignment.accessMode,
      openEvaluatorsLimit: assignment.accessMode === "open" ? (assignment.openEvaluatorsLimit ?? null) : null,
      openClosedAt: assignment.accessMode === "open" ? (assignment.openClosedAt ?? null) : null,
      openTakenCount: assignment.accessMode === "open" ? assignment.gradedEvaluators.length : null,
      restrictedToSessionPeriod: assignment.restrictedToSessionPeriod,
      relativeWeight: scoped ? null : (assignment.relativeWeight ?? null),
      createdAt: assignment.createdAt ?? null,
    };

    return {
      formAssignment,
      formName: input.formTitles.get(assignment.formId) ?? "",
      evaluators,
      aggregateStatus: pickAggregateStatus(
        evaluators.map((row) => row.evaluation?.status).filter((status): status is EvaluationStatus => Boolean(status)),
      ),
    };
  };

  const buildProjectGroups = (assignments: LiveRawFormAssignment[]): LiveProjectGroup[] => {
    const ordered = [...assignments].sort(
      (a, b) => Date.parse(a.createdAt ?? "") - Date.parse(b.createdAt ?? "") || a.id.localeCompare(b.id),
    );
    const byProject = new Map<string, LiveFormAssignmentGroup[]>();
    for (const assignment of ordered) {
      if (!input.projects.has(assignment.projectId)) continue;
      if (projectId && assignment.projectId !== projectId) continue;
      const group = buildAssignmentGroup(assignment);
      if (!group) continue;
      byProject.set(assignment.projectId, [...(byProject.get(assignment.projectId) ?? []), group]);
    }

    return Array.from(byProject, ([id, formAssignments]) => {
      const card = input.projects.get(id)!;
      return {
        projectId: id,
        projectName: card.name,
        projectImageUrl: card.imageUrl,
        projectDescription: card.description,
        groupMembers: card.groupMembers,
        disciplines: card.disciplineIds.map((disciplineId) => input.disciplines.get(disciplineId)).filter((item): item is LiveDisciplineItem => Boolean(item)),
        formAssignments,
      };
    });
  };

  const assignmentsById = new Map(input.formAssignments.map((assignment) => [assignment.id, assignment]));
  const sessionIdsByAssignment = new Map(input.sessionAssignments.map((link) => [link.formAssignmentId, link.eventSessionId]));
  const assignedSessionIds = new Set(input.sessionAssignments.map((link) => link.eventSessionId));

  const groups: LiveEvaluationGroup[] = [];
  for (const session of input.sessions) {
    // Sessão órfã (a data deixou de existir no período) só aparece se ainda carrega vínculos — senão perderia avaliações.
    if (session.orphaned && !assignedSessionIds.has(session.id)) continue;

    const assignments = input.sessionAssignments
      .filter((link) => link.eventSessionId === session.id)
      .map((link) => assignmentsById.get(link.formAssignmentId))
      .filter((assignment): assignment is LiveRawFormAssignment => Boolean(assignment));
    const projects = buildProjectGroups(assignments);
    // Sessão sem nenhum vínculo no live é de visualização: aparece para todos, inclusive filtrando por avaliador.
    // Só a agenda de um projeto (projectId) continua mostrando apenas as sessões dele.
    const isViewOnly = !assignments.some((assignment) => input.projects.has(assignment.projectId));
    if (filtering && projects.length === 0 && (projectId || !isViewOnly)) continue;

    const occurrence = toLiveOccurrence(session, input.period);
    groups.push({
      occurrence,
      temporalState: toTemporalState(occurrence.startsAt, occurrence.endsAt, now),
      projects,
      isUnassigned: false,
    });
  }
  groups.sort((a, b) => Date.parse(a.occurrence.startsAt) - Date.parse(b.occurrence.startsAt));

  const unassignedProjects = buildProjectGroups(input.formAssignments.filter((assignment) => !sessionIdsByAssignment.has(assignment.id)));
  const unassigned: LiveEvaluationGroup | null =
    unassignedProjects.length === 0
      ? null
      : {
          occurrence: {
            id: UNASSIGNED_GROUP_ID,
            eventId: input.formAssignments[0]?.eventId ?? "",
            slotId: null,
            startsAt: input.unassignedWindow.startsAt,
            endsAt: input.unassignedWindow.endsAt,
            status: "scheduled",
            meta: { title: "Horário livre" },
          },
          temporalState: toTemporalState(input.unassignedWindow.startsAt, input.unassignedWindow.endsAt, now),
          projects: unassignedProjects,
          isUnassigned: true,
        };

  return { groups, unassigned };
};

export interface LiveActiveInput {
  /** Avaliações `in_progress` do evento (resumos). */
  evaluations: LiveEvaluationSummary[];
  formAssignments: LiveRawFormAssignment[];
  projects: Map<string, LiveProjectCard>;
  formTitles: Map<string, string>;
  limit?: number;
}

/** Quem está avaliando o quê agora, mais recente primeiro. Avaliação cujo avaliador saiu do vínculo é ignorada. */
export const buildLiveActiveEvaluations = (input: LiveActiveInput): LiveActiveEvaluation[] => {
  const assignments = new Map(input.formAssignments.map((assignment) => [assignment.id, assignment]));
  const rows: LiveActiveEvaluation[] = [];

  for (const evaluation of input.evaluations) {
    if (evaluation.status !== "in_progress") continue;
    const assignment = assignments.get(evaluation.formAssignmentId);
    const project = input.projects.get(evaluation.projectId);
    const member = assignment?.gradedEvaluators.find((candidate) => candidate.userId === evaluation.evaluatorId);
    const evaluator = member ?? (evaluation.invitedName ? { userId: evaluation.evaluatorId, name: evaluation.invitedName, avatarUrl: null } : null) ?? (evaluation.externalName ? { userId: evaluation.evaluatorId, name: `${evaluation.externalName} (externo)`, avatarUrl: null } : null);
    if (!assignment || !project || !evaluator) continue;

    rows.push({
      evaluationId: evaluation.id,
      evaluator: { id: evaluator.userId, name: evaluator.name, ...(evaluator.avatarUrl ? { avatarUrl: evaluator.avatarUrl } : {}) },
      projectId: project.id,
      projectName: project.name,
      formAssignmentId: assignment.id,
      formName: input.formTitles.get(assignment.formId) ?? "",
      lastActivityAt: evaluation.updatedAt ?? evaluation.createdAt ?? new Date(0).toISOString(),
    });
  }

  rows.sort((a, b) => Date.parse(b.lastActivityAt) - Date.parse(a.lastActivityAt));
  return input.limit ? rows.slice(0, input.limit) : rows;
};
