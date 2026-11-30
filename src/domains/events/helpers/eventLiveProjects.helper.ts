import { LiveDisciplineItem, LiveEvaluationSummary } from "../dtos/eventLiveEvaluations.dto";
import {
  LiveFilterTargets,
  LiveProjectEvaluationState,
  LiveProjectFacets,
  LiveProjectGroupMember,
  LiveProjectItem,
  LiveProjectSessionOption,
  LiveProjectSort,
  LiveProjectSummary,
} from "../dtos/eventLiveProjects.dto";
import { LiveRawFormAssignment, evaluationByKey } from "./eventLiveEvaluations.helper";
import { isOpenAssignmentAccepting } from "./eventLive.helper";

/**
 * Regra única do estado agregado de um projeto (espelha `resolveLiveProjectState` do front):
 * sem avaliação prevista → `unassigned`; todas concluídas → `completed`; alguma concluída ou em andamento/pausada →
 * `in_progress`; só vínculos abertos que ninguém pegou → `open`; senão `pending`.
 */
export const resolveLiveProjectState = (input: {
  totalEvaluations: number;
  completedEvaluations: number;
  hasOngoing: boolean;
  openAwaiting?: number;
}): LiveProjectEvaluationState => {
  if (input.totalEvaluations === 0) return "unassigned";
  if (input.completedEvaluations === input.totalEvaluations) return "completed";
  if (input.completedEvaluations > 0 || input.hasOngoing) return "in_progress";
  if (input.openAwaiting && input.openAwaiting === input.totalEvaluations) return "open";
  return "pending";
};

/** Projeto como vem do Mongo, já enxuto (só o que o card usa). */
export interface LiveProjectRecord {
  id: string;
  name: string;
  description: string | null;
  imageUrl: string | null;
  groupMembers: { id: string; name: string; avatar?: string | null; isLeader?: boolean }[];
  disciplineIds: string[];
}

export interface LiveProjectsInput {
  /** Só projetos que participam do live (publicados, não apagados/arquivados). */
  projects: LiveProjectRecord[];
  disciplines: Map<string, LiveDisciplineItem>;
  formAssignments: LiveRawFormAssignment[];
  sessionAssignments: { formAssignmentId: string; eventSessionId: string }[];
  /** Resumos de avaliação (andamento). Quem não gerencia já os recebe filtrados pelas próprias. */
  evaluations: Pick<LiveEvaluationSummary, "formAssignmentId" | "evaluatorId" | "status">[];
  /** Id do membro de quem consulta (o mesmo `userId` dos avaliadores do vínculo); `null` = sem vínculo. */
  currentEvaluatorId: string | null;
  /**
   * Visão restrita (não gerencia): totais e andamento contam só os vínculos DO PRÓPRIO usuário; projeto que ele não avalia
   * vem sem andamento nenhum (`evaluationState: null`) — o andamento dos outros avaliadores é informação de gestão.
   */
  scoped: boolean;
}

const ONGOING_STATUSES = new Set(["in_progress"]);
const FINISHED_STATUSES = new Set<string>(["completed", "no_show", "not_evaluated"]);

export interface ProjectEvaluationTally {
  totalEvaluations: number;
  /** Finalizadas: concluídas + sem nota (não compareceu / não avaliado). */
  completedEvaluations: number;
  /** Só as com nota (completed) — decide "avaliado" no status do projeto. */
  gradedEvaluations: number;
  hasOngoing: boolean;
  /** Vínculos abertos que ninguém pegou (e não encerrados): a avaliação só nasce no claim, mas já conta como 1 prevista em `total`. */
  openAwaiting: number;
}

/**
 * Agregado das avaliações de UM projeto a partir dos vínculos dele: cada avaliador de cada vínculo é 1 avaliação
 * (`total` pela CONFIGURAÇÃO) e `completed`/`ongoing` olham o status da avaliação (`byKey`, ver
 * `evaluationByKey`). `include` recorta os avaliadores considerados (visão restrita = só os do próprio usuário).
 * Fonte única do agregado — o live e a aba "Geral" usam esta função + `resolveLiveProjectState`.
 */
export const tallyProjectEvaluations = (
  assignments: LiveRawFormAssignment[],
  byKey: Map<string, Pick<LiveEvaluationSummary, "status">>,
  include: (evaluator: LiveRawFormAssignment["gradedEvaluators"][number]) => boolean = () => true,
  isOpenAwaiting: (assignment: LiveRawFormAssignment) => boolean = (assignment) =>
    assignment.accessMode === "open" && !assignment.openClosedAt && assignment.gradedEvaluators.length === 0,
): ProjectEvaluationTally => {
  let totalEvaluations = 0;
  let completedEvaluations = 0;
  let gradedEvaluations = 0;
  let hasOngoing = false;
  let openAwaiting = 0;

  for (const assignment of assignments) {
    if (isOpenAwaiting(assignment)) openAwaiting += 1;
    for (const evaluator of assignment.gradedEvaluators) {
      if (!include(evaluator)) continue;

      totalEvaluations += 1;
      const status = byKey.get(`${assignment.id}:${evaluator.userId}`)?.status;
      // Finalizada: com nota ou sem (não compareceu / não avaliado) — nada mais a fazer nela.
      if (status && FINISHED_STATUSES.has(status)) completedEvaluations += 1;
      if (status === "completed") gradedEvaluations += 1;
      else if (status && ONGOING_STATUSES.has(status)) hasOngoing = true;
    }
  }

  return { totalEvaluations: totalEvaluations + openAwaiting, completedEvaluations, gradedEvaluations, hasOngoing, openAwaiting };
};

const NO_SHOW_TERMINAL = FINISHED_STATUSES;

const toGroupMember =(member: LiveProjectRecord["groupMembers"][number]): LiveProjectGroupMember => ({
  id: member.id,
  name: member.name,
  avatar: member.avatar ?? null,
  isLeader: member.isLeader === true,
});

/**
 * Uma entrada por projeto do live, com o agregado das avaliações. `total` conta pela CONFIGURAÇÃO (avaliadores de
 * cada vínculo — existe antes do evento começar, quando ainda não há avaliações); `completed`/`ongoing` olham a avaliação
 * de cada vínculo × avaliador. Função pura — toda leitura de Mongo acontece antes, no serviço.
 */
export const buildLiveProjectItems = (input: LiveProjectsInput): LiveProjectItem[] => {
  const { currentEvaluatorId, scoped } = input;
  const byKey = evaluationByKey(input.evaluations);

  const assignmentsByProject = new Map<string, LiveRawFormAssignment[]>();
  for (const assignment of input.formAssignments) {
    const list = assignmentsByProject.get(assignment.projectId) ?? [];
    list.push(assignment);
    assignmentsByProject.set(assignment.projectId, list);
  }

  const sessionByAssignment = new Map<string, string[]>();
  for (const link of input.sessionAssignments) {
    const list = sessionByAssignment.get(link.formAssignmentId) ?? [];
    if (!list.includes(link.eventSessionId)) list.push(link.eventSessionId);
    sessionByAssignment.set(link.formAssignmentId, list);
  }

  return input.projects.map((project) => {
    const assignments = assignmentsByProject.get(project.id) ?? [];

    const isMine = (evaluator: LiveRawFormAssignment["gradedEvaluators"][number]) =>
      currentEvaluatorId !== null && evaluator.userId === currentEvaluatorId;
    const isAssignedToMe = assignments.some((assignment) => assignment.gradedEvaluators.some(isMine));
    // Visão restrita: aberto com vaga em que ele ainda não está = 1 prevista para ELE (outros já terem pegado não fecha
    // o vínculo — o teto é `openEvaluatorsLimit`). A gestão segue a regra geral: aberto vazio = 1 prevista.
    const tally = scoped
      ? tallyProjectEvaluations(
          assignments,
          byKey,
          isMine,
          (assignment) => isOpenAssignmentAccepting(assignment) && !assignment.gradedEvaluators.some(isMine),
        )
      : tallyProjectEvaluations(assignments, byKey);
    const { totalEvaluations, completedEvaluations } = tally;
    // Vaga aberta sem ninguém não expõe andamento de terceiros: quem pode avaliar também a vê.
    const canViewProgress = !scoped || isAssignedToMe || tally.openAwaiting > 0;

    const sessionIds = [...new Set(assignments.flatMap((assignment) => sessionByAssignment.get(assignment.id) ?? []))];

    // "Grupo não compareceu" no projeto: só a gestão, sem nada respondido e com algo pendente (avaliação ou vaga aberta).
    const statuses = assignments.flatMap((assignment) =>
      assignment.gradedEvaluators.map((evaluator) => byKey.get(`${assignment.id}:${evaluator.userId}`)?.status),
    );
    const canMarkNoShow =
      !scoped &&
      !statuses.some((status) => status === "completed" || status === "in_progress") &&
      (statuses.some((status) => !!status && !NO_SHOW_TERMINAL.has(status)) ||
        assignments.some((assignment) => assignment.accessMode === "open" && !assignment.openClosedAt));

    return {
      id: project.id,
      name: project.name,
      description: project.description ?? null,
      ...(project.imageUrl ? { avatarUrl: project.imageUrl } : {}),
      groupMembers: project.groupMembers.map(toGroupMember),
      disciplines: project.disciplineIds
        .map((id) => input.disciplines.get(id))
        .filter((discipline): discipline is LiveDisciplineItem => Boolean(discipline)),
      sessionIds,
      totalEvaluations,
      completedEvaluations,
      evaluationState: canViewProgress
        ? resolveLiveProjectState(tally)
        : null,
      isAssignedToMe,
      canMarkNoShow,
    };
  });
};

/** Minúsculas e sem acento — "avaliacao" acha "Avaliação". */
export const normalizeLiveSearchText = (value: string): string =>
  value
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "");

const matchesSearch = (project: LiveProjectItem, search: string): boolean => {
  const term = normalizeLiveSearchText(search.trim());
  if (!term) return true;
  const haystack = [
    project.name,
    project.description ?? "",
    ...project.disciplines.map((discipline) => discipline.name),
    ...project.groupMembers.map((member) => member.name),
  ];
  return haystack.some((text) => normalizeLiveSearchText(text).includes(term));
};

export interface LiveProjectFilters {
  search?: string;
  disciplineId?: string;
  /** Qualquer uma delas (OU). */
  sessionIds?: string[];
  /** Qualquer um deles (OU). */
  projectIds?: string[];
  state?: LiveProjectEvaluationState;
}

export const filterLiveProjects = (items: LiveProjectItem[], filters: LiveProjectFilters): LiveProjectItem[] =>
  items
    .filter((project) => !filters.search || matchesSearch(project, filters.search))
    .filter((project) => !filters.disciplineId || project.disciplines.some((discipline) => discipline.id === filters.disciplineId))
    .filter((project) => !filters.sessionIds?.length || project.sessionIds.some((id) => filters.sessionIds!.includes(id)))
    .filter((project) => !filters.projectIds?.length || filters.projectIds.includes(project.id))
    .filter((project) => !filters.state || project.evaluationState === filters.state);

// Sem andamento visível (-1) fica sempre por último na ordenação por progresso, nos dois sentidos.
const progressRatio = (project: LiveProjectItem): number =>
  project.evaluationState === null
    ? -1
    : project.totalEvaluations === 0
      ? 0
      : project.completedEvaluations / project.totalEvaluations;
const hiddenLast = (a: LiveProjectItem, b: LiveProjectItem) =>
  Number(a.evaluationState === null) - Number(b.evaluationState === null);

const byName = (a: LiveProjectItem, b: LiveProjectItem) => a.name.localeCompare(b.name, "pt-BR");

const SORTERS: Record<LiveProjectSort, (a: LiveProjectItem, b: LiveProjectItem) => number> = {
  nameAsc: byName,
  nameDesc: (a, b) => byName(b, a),
  progressDesc: (a, b) => progressRatio(b) - progressRatio(a) || byName(a, b),
  progressAsc: (a, b) => hiddenLast(a, b) || progressRatio(a) - progressRatio(b) || byName(a, b),
};

/** Não muta a entrada. */
export const sortLiveProjects = (items: LiveProjectItem[], sort: LiveProjectSort): LiveProjectItem[] =>
  [...items].sort(SORTERS[sort]);

export const summarizeLiveProjects = (items: LiveProjectItem[]): LiveProjectSummary => {
  const count = (state: LiveProjectEvaluationState) => items.filter((project) => project.evaluationState === state).length;
  return {
    total: items.length,
    completed: count("completed"),
    inProgress: count("in_progress"),
    pending: count("pending"),
    open: count("open"),
    unassigned: count("unassigned"),
  };
};

/**
 * Opções dos filtros a partir do escopo: disciplinas dos projetos (A→Z) e as sessões em que eles aparecem, na ordem
 * recebida em `orderedSessions` (cronológica). Sessão sem projeto no escopo não vira opção.
 */
export const buildLiveProjectFacets = (
  items: LiveProjectItem[],
  orderedSessions: LiveProjectSessionOption[],
): LiveProjectFacets => {
  const disciplines = new Map<string, LiveDisciplineItem>();
  const sessionIds = new Set<string>();
  for (const project of items) {
    project.disciplines.forEach((discipline) => disciplines.set(discipline.id, discipline));
    project.sessionIds.forEach((id) => sessionIds.add(id));
  }

  return {
    disciplines: [...disciplines.values()].sort((a, b) => a.name.localeCompare(b.name, "pt-BR")),
    sessions: orderedSessions.filter((session) => sessionIds.has(session.id)),
  };
};

export const paginateLiveProjects = <T>(items: T[], page: number, pageSize: number): T[] => {
  const start = (page - 1) * pageSize;
  return items.slice(start, start + pageSize);
};

/** Dá nome aos ids pedidos nos filtros, na ordem pedida; id que não está no evento fica de fora. */
export const resolveLiveFilterTargets = (
  requested: { sessionIds?: string[]; projectIds?: string[] },
  sessions: LiveProjectSessionOption[],
  projects: { id: string; name: string }[],
): LiveFilterTargets => {
  const pick = <T extends { id: string }>(ids: string[] | undefined, pool: T[]) =>
    [...new Set(ids ?? [])].flatMap((id) => pool.find((item) => item.id === id) ?? []);
  return {
    sessions: pick(requested.sessionIds, sessions),
    projects: pick(requested.projectIds, projects).map(({ id, name }) => ({ id, name })),
  };
};
