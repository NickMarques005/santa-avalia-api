import { LiveEvaluationSummary } from "../dtos/eventLiveEvaluations.dto";
import {
  EVENT_GENERAL_CLOSED_PROJECT_STATUSES,
  EVENT_GENERAL_OPEN_PROJECT_STATUSES,
  EventGeneralEvaluatorCoverage,
  EventGeneralProjectBucket,
  EventGeneralProjects,
  EventGeneralProjectStatus,
  EventGeneralResourceStat,
  EventGeneralTaskItem,
  EventGeneralTasks,
} from "../dtos/eventGeneral.dto";
import { LiveRawFormAssignment, evaluationByKey } from "./eventLiveEvaluations.helper";
import { resolveLiveProjectState, tallyProjectEvaluations } from "./eventLiveProjects.helper";
import { resolveProjectStatus } from "@domains/projects/helpers/projectStatus.helper";

/** Total + novos na janela → variação. Deleções não entram: a base é `total - added` (aproximação barata e estável). */
export const computeResourceStat = (total: number, added: number): EventGeneralResourceStat => {
  const safeAdded = Math.min(Math.max(added, 0), total);
  const previous = total - safeAdded;

  let changePct: number | null;
  if (safeAdded === 0) changePct = 0;
  else if (previous > 0) changePct = Math.round((safeAdded / previous) * 100);
  else changePct = null; // nasceu tudo dentro da janela — sem base pra um percentual

  return { total, added: safeAdded, changePct };
};

/**
 * Percentuais inteiros que fecham em 100 (método do maior resto): arredondar cada fatia isolada deixa a soma em
 * 99/101 e o gráfico "mente". Sem itens (soma 0) tudo é 0.
 */
export const allocatePercentages = (counts: number[]): number[] => {
  const total = counts.reduce((sum, count) => sum + count, 0);
  if (total === 0) return counts.map(() => 0);

  const exact = counts.map((count) => (count / total) * 100);
  const floors = exact.map(Math.floor);
  let remainder = 100 - floors.reduce((sum, value) => sum + value, 0);

  // Quem tem a maior parte fracionária recebe o que sobrou (empate: o de maior contagem, depois a ordem original)
  const order = exact
    .map((value, index) => ({ index, fraction: value - floors[index] }))
    .sort((a, b) => b.fraction - a.fraction || counts[b.index] - counts[a.index] || a.index - b.index);

  for (const { index } of order) {
    if (remainder <= 0) break;
    floors[index] += 1;
    remainder -= 1;
  }
  return floors;
};

export interface GeneralProjectRecord {
  id: string;
  isPublished: boolean;
}

export interface GeneralProjectsInput {
  /** Todos os projetos do evento (não apagados/arquivados), inclusive rascunhos. */
  projects: GeneralProjectRecord[];
  formAssignments: LiveRawFormAssignment[];
  evaluations: Pick<LiveEvaluationSummary, "formAssignmentId" | "evaluatorId" | "status">[];
  /** Evento encerrado ou cancelado: a distribuição passa a mostrar o resultado final em vez do andamento. */
  eventClosed?: boolean;
}

/**
 * Distribuição dos projetos por status + cobertura de avaliadores. Mesma regra do live: o estado de um projeto
 * publicado vem de `resolveLiveProjectState` sobre o agregado das avaliações; rascunho é status próprio.
 * Com o evento encerrado o estado vem de `resolveProjectStatus` (avaliado / incompleto / não avaliado).
 * "Tem avaliador" = o projeto não está `unassigned` (ao menos 1 avaliador configurado em algum vínculo), valendo
 * também pra rascunhos — é o que falta resolver antes de publicar.
 */
export const buildGeneralProjects = (input: GeneralProjectsInput): EventGeneralProjects => {
  const byKey = evaluationByKey(input.evaluations);

  const assignmentsByProject = new Map<string, LiveRawFormAssignment[]>();
  for (const assignment of input.formAssignments) {
    const list = assignmentsByProject.get(assignment.projectId) ?? [];
    list.push(assignment);
    assignmentsByProject.set(assignment.projectId, list);
  }

  const eventClosed = input.eventClosed === true;
  const statuses = eventClosed ? EVENT_GENERAL_CLOSED_PROJECT_STATUSES : EVENT_GENERAL_OPEN_PROJECT_STATUSES;
  const counts = new Map<EventGeneralProjectStatus, number>(statuses.map((status) => [status, 0]));
  let covered = 0;

  for (const project of input.projects) {
    const tally = tallyProjectEvaluations(assignmentsByProject.get(project.id) ?? [], byKey);
    const state = resolveLiveProjectState(tally);
    if (state !== "unassigned") covered += 1;

    // A Geral não tem fatia própria para "aberto": vaga sem ninguém é avaliação pendente.
    let status: EventGeneralProjectStatus = state === "open" ? "pending" : state;
    if (!project.isPublished) status = "draft";
    else if (eventClosed) {
      const outcome = resolveProjectStatus(tally, true);
      status = outcome === "evaluated" ? "completed" : (outcome as EventGeneralProjectStatus);
    }
    counts.set(status, (counts.get(status) ?? 0) + 1);
  }

  const total = input.projects.length;
  const percentages = allocatePercentages(statuses.map((status) => counts.get(status) ?? 0));
  const distribution: EventGeneralProjectBucket[] = statuses.map((status, index) => ({
    status,
    count: counts.get(status) ?? 0,
    percentage: percentages[index],
  }));

  const evaluatorCoverage: EventGeneralEvaluatorCoverage = {
    covered,
    uncovered: total - covered,
    total,
    percentage: total === 0 ? 0 : Math.round((covered / total) * 100),
  };

  return { total, distribution, evaluatorCoverage };
};

/** Tarefa como vem do Mongo (lean), já enxuta. */
export interface GeneralTaskRecord {
  _id: unknown;
  title: string;
  scope: string;
  status: string;
  dueDate?: Date | string | null;
  checklist?: { done?: boolean }[] | null;
}

const toIso = (value: Date | string | null | undefined): string | null => {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
};

export const toGeneralTaskItem = (doc: GeneralTaskRecord, now: Date): EventGeneralTaskItem => {
  const dueDate = toIso(doc.dueDate);
  const checklist = doc.checklist ?? [];

  return {
    id: String(doc._id),
    title: doc.title,
    scope: doc.scope === "project" ? "project" : "event",
    status: doc.status === "in_progress" || doc.status === "blocked" ? doc.status : "todo",
    dueDate,
    overdue: dueDate !== null && new Date(dueDate).getTime() < now.getTime(),
    checklist: checklist.length > 0 ? { done: checklist.filter((item) => item.done === true).length, total: checklist.length } : null,
  };
};

export const buildGeneralTasks = (input: {
  total: number;
  pending: number;
  overdue: number;
  items: GeneralTaskRecord[];
  now: Date;
}): EventGeneralTasks => ({
  total: input.total,
  pending: input.pending,
  overdue: input.overdue,
  items: input.items.map((doc) => toGeneralTaskItem(doc, input.now)),
});
