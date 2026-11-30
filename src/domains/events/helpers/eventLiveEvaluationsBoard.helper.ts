import { EvaluationStatus } from "@domains/evaluations/models/evaluation.model.types";
import {
  LiveDisciplineItem,
  LiveEvaluationGroup,
  LiveEvaluationGroupsResponse,
  LiveEvaluationSummary,
  LiveEvaluatorRow,
  LiveFormAssignmentGroup,
  LiveProjectGroup,
} from "../dtos/eventLiveEvaluations.dto";
import {
  LIVE_BOARD_SECTIONS,
  LIVE_BOARD_UNASSIGNED_SESSION_ID,
  LiveBoardFormAssignment,
  LiveBoardGroup,
  LiveBoardProject,
  LiveBoardSection,
  LiveEvaluationCounts,
  LiveEvaluationStatusFilter,
  LiveEvaluationsPage,
} from "../dtos/eventLiveEvaluationsBoard.dto";
import { LiveProjectFacets } from "../dtos/eventLiveProjects.dto";
import { normalizeLiveSearchText } from "./eventLiveProjects.helper";

/**
 * Aba "Avaliações" do live: filtro → ordem global → fatia por avaliação. Tudo puro — a leitura de Mongo e a
 * resolução de escopo acontecem antes, no serviço. O que torna a paginação confiável é a ORDEM determinística:
 * seção (em andamento → próximas → encerradas → sem sessão), sessão, projeto (nome), vínculo, avaliador (nome).
 */

export interface LiveBoardFilters {
  search?: string;
  status?: LiveEvaluationStatusFilter;
  disciplineId?: string;
  /** Qualquer uma delas (OU); `unassigned` = horário livre. */
  sessionIds?: string[];
  /** Qualquer um deles (OU). */
  projectIds?: string[];
  /** Uma avaliação específica: sobra só a linha do avaliador dono dela (link de atividades). */
  evaluationId?: string;
}

const STATUS_MATCHERS: Record<LiveEvaluationStatusFilter, (evaluation: LiveEvaluationSummary) => boolean> = {
  open: ({ status }) => status === "scheduled" || status === "available" || status === "overdue" || status === "in_progress",
  overdue: ({ status }) => status === "overdue",
  completed: ({ status, discarded }) => status === "completed" && !discarded,
  discarded: ({ discarded }) => discarded,
  notDone: ({ status }) => status === "not_evaluated" || status === "no_show",
};

const byText = (a: string, b: string) => a.localeCompare(b, "pt-BR");

// Vínculo sem avaliador (aberto que ninguém pegou ou designado vazio) = 1 avaliação prevista, como no painel do live.
const countOf = (rows: LiveEvaluatorRow[]): LiveEvaluationCounts => {
  const count = (status: EvaluationStatus) => rows.filter((row) => row.evaluation?.status === status).length;
  return {
    total: Math.max(rows.length, 1),
    completed: count("completed"),
    noGrade: count("no_show") + count("not_evaluated"),
    overdue: count("overdue"),
    inProgress: count("in_progress"),
  };
};

const sumCounts = (parts: LiveEvaluationCounts[]): LiveEvaluationCounts =>
  parts.reduce(
    (acc, part) => ({
      total: acc.total + part.total,
      completed: acc.completed + part.completed,
      noGrade: acc.noGrade + part.noGrade,
      overdue: acc.overdue + part.overdue,
      inProgress: acc.inProgress + part.inProgress,
    }),
    { total: 0, completed: 0, noGrade: 0, overdue: 0, inProgress: 0 },
  );

// ─── Filtro ──────────────────────────────────────────────────────────────────────────────────────────────

const assignmentMatches = (
  assignment: LiveFormAssignmentGroup,
  project: LiveProjectGroup,
  sessionTitle: string,
  filters: LiveBoardFilters,
): boolean => {
  if (filters.status) {
    const matches = STATUS_MATCHERS[filters.status];
    if (!assignment.evaluators.some((row) => row.evaluation && matches(row.evaluation))) return false;
  }
  const term = filters.search ? normalizeLiveSearchText(filters.search.trim()) : "";
  if (!term) return true;
  // O termo vale para o contexto inteiro: casar com a sessão ou o projeto mantém o que está dentro deles.
  const haystack = [sessionTitle, project.projectName, assignment.formName, ...assignment.evaluators.map((row) => row.evaluator.name)];
  return haystack.some((text) => normalizeLiveSearchText(text).includes(term));
};

/** Mantém só o que casa; projeto/sessão que ficam sem vínculo somem. Não muta a entrada. */
export const filterLiveBoardGroups = (groups: LiveEvaluationGroup[], filters: LiveBoardFilters): LiveEvaluationGroup[] =>
  groups.flatMap((group) => {
    if (filters.sessionIds?.length) {
      const id = group.isUnassigned ? LIVE_BOARD_UNASSIGNED_SESSION_ID : group.occurrence.id;
      if (!filters.sessionIds.includes(id)) return [];
    }
    const sessionTitle = group.isUnassigned ? "Horário livre" : (group.occurrence.meta?.title ?? "");

    const projects = group.projects.flatMap((project) => {
      if (filters.projectIds?.length && !filters.projectIds.includes(project.projectId)) return [];
      if (filters.disciplineId && !project.disciplines.some((discipline) => discipline.id === filters.disciplineId)) return [];
      const formAssignments = project.formAssignments
        .map((assignment) => {
          if (!filters.evaluationId) return assignment;
          const evaluators = assignment.evaluators.filter((row) => row.evaluation?.id === filters.evaluationId);
          return { ...assignment, evaluators };
        })
        .filter((assignment) => !filters.evaluationId || assignment.evaluators.length > 0)
        .filter((assignment) => assignmentMatches(assignment, project, sessionTitle, filters));
      return formAssignments.length > 0 ? [{ ...project, formAssignments }] : [];
    });
    return projects.length > 0 ? [{ ...group, projects }] : [];
  });

// ─── Ordem + totais ──────────────────────────────────────────────────────────────────────────────────────

const sectionOf = (group: LiveEvaluationGroup): LiveBoardSection => (group.isUnassigned ? "unassigned" : group.temporalState);

const SECTION_ORDER: Record<LiveBoardSection, number> = { active: 0, future: 1, ended: 2, unassigned: 3 };

const compareGroups = (a: LiveBoardGroup, b: LiveBoardGroup): number => {
  if (a.section !== b.section) return SECTION_ORDER[a.section] - SECTION_ORDER[b.section];
  const start = Date.parse(a.occurrence.startsAt) - Date.parse(b.occurrence.startsAt);
  const end = Date.parse(b.occurrence.endsAt) - Date.parse(a.occurrence.endsAt);
  // encerradas: a mais recente primeiro; as demais: a que começa antes primeiro
  const primary = a.section === "ended" ? end : start;
  return primary || a.occurrence.id.localeCompare(b.occurrence.id);
};

/** Ordena e calcula os totais do conjunto INTEIRO (antes de fatiar). */
export const toLiveBoardGroups = (groups: LiveEvaluationGroup[]): LiveBoardGroup[] =>
  groups
    .map((group): LiveBoardGroup => {
      const projects = [...group.projects]
        .sort((a, b) => byText(a.projectName, b.projectName) || a.projectId.localeCompare(b.projectId))
        .map((project): LiveBoardProject => {
          const formAssignments = project.formAssignments.map(
            (assignment): LiveBoardFormAssignment => ({
              ...assignment,
              evaluators: [...assignment.evaluators].sort(
                (a, b) => byText(a.evaluator.name, b.evaluator.name) || a.evaluator.userId.localeCompare(b.evaluator.userId),
              ),
              summary: countOf(assignment.evaluators),
            }),
          );
          return {
            ...project,
            formAssignments,
            formAssignmentCount: formAssignments.length,
            summary: sumCounts(formAssignments.map((assignment) => assignment.summary)),
          };
        });
      return {
        occurrence: group.occurrence,
        temporalState: group.temporalState,
        isUnassigned: group.isUnassigned,
        section: sectionOf(group),
        projects,
        summary: sumCounts(projects.map((project) => project.summary)),
      };
    })
    .sort(compareGroups);

// ─── Fatia ───────────────────────────────────────────────────────────────────────────────────────────────

/** Um vínculo sem avaliador ainda ocupa 1 posição (conta como 1 prevista: "0/1") — não pode sumir da paginação. */
const slotsOf = (assignment: LiveBoardFormAssignment): number => Math.max(1, assignment.evaluators.length);

export const countLiveBoardSlots = (groups: LiveBoardGroup[]): number =>
  groups.reduce(
    (total, group) =>
      total +
      group.projects.reduce((sum, project) => sum + project.formAssignments.reduce((acc, a) => acc + slotsOf(a), 0), 0),
    0,
  );

/**
 * Recorta as posições [(page-1)*pageSize, page*pageSize) da lista plana (sessão → projeto → vínculo → avaliador),
 * reconstruindo a hierarquia só com o que cai na fatia. Os `summary` seguem sendo os do conjunto inteiro.
 */
export const paginateLiveBoardGroups = (groups: LiveBoardGroup[], page: number, pageSize: number): LiveBoardGroup[] => {
  const from = (page - 1) * pageSize;
  const to = from + pageSize;
  let cursor = 0;

  return groups.flatMap((group) => {
    const projects = group.projects.flatMap((project) => {
      const formAssignments = project.formAssignments.flatMap((assignment) => {
        const start = cursor;
        cursor += slotsOf(assignment);
        const first = Math.max(from, start);
        const last = Math.min(to, cursor);
        if (first >= last) return [];
        return [{ ...assignment, evaluators: assignment.evaluators.slice(first - start, last - start) }];
      });
      return formAssignments.length > 0 ? [{ ...project, formAssignments }] : [];
    });
    return projects.length > 0 ? [{ ...group, projects }] : [];
  });
};

// ─── Facets ──────────────────────────────────────────────────────────────────────────────────────────────

/** Disciplinas dos projetos (A→Z) e sessões com projetos (cronológicas; "Horário livre" por último). */
export const buildLiveBoardFacets = (groups: LiveEvaluationGroup[]): LiveProjectFacets => {
  const disciplines = new Map<string, LiveDisciplineItem>();
  groups.forEach((group) =>
    group.projects.forEach((project) => project.disciplines.forEach((discipline) => disciplines.set(discipline.id, discipline))),
  );

  const withProjects = groups.filter((group) => group.projects.length > 0);
  const sessions = withProjects
    .filter((group) => !group.isUnassigned)
    .sort((a, b) => Date.parse(a.occurrence.startsAt) - Date.parse(b.occurrence.startsAt))
    .map((group) => ({ id: group.occurrence.id, title: group.occurrence.meta?.title ?? "Sessão" }));
  if (withProjects.some((group) => group.isUnassigned)) {
    sessions.push({ id: LIVE_BOARD_UNASSIGNED_SESSION_ID, title: "Horário livre" });
  }

  return { disciplines: [...disciplines.values()].sort((a, b) => byText(a.name, b.name)), sessions };
};

// ─── Montagem ────────────────────────────────────────────────────────────────────────────────────────────

export interface LiveEvaluationsPageInput {
  /** A hierarquia completa do escopo (resultado de `loadLiveEvaluationGroups`). */
  response: LiveEvaluationGroupsResponse;
  filters: LiveBoardFilters;
  page: number;
  pageSize: number;
  asOf: Date;
  canViewAll: boolean;
}

export const buildLiveEvaluationsPage = (input: LiveEvaluationsPageInput): Omit<LiveEvaluationsPage, "targets"> => {
  const scopeGroups = [...input.response.groups, ...(input.response.unassigned ? [input.response.unassigned] : [])];
  const ordered = toLiveBoardGroups(filterLiveBoardGroups(scopeGroups, input.filters));

  const sectionCounts = Object.fromEntries(
    LIVE_BOARD_SECTIONS.map((section) => [section, ordered.filter((group) => group.section === section).length]),
  ) as Record<LiveBoardSection, number>;

  return {
    groups: paginateLiveBoardGroups(ordered, input.page, input.pageSize),
    total: countLiveBoardSlots(ordered),
    page: input.page,
    pageSize: input.pageSize,
    asOf: input.asOf.toISOString(),
    sectionCounts,
    facets: buildLiveBoardFacets(scopeGroups),
    canViewAll: input.canViewAll,
  };
};
