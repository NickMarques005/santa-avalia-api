import { z } from "zod";
import { LiveProjectEvaluationState } from "./eventLiveProjects.dto";

/**
 * Aba "Geral" da edição do evento (`GET /events/:id/general`). Espelha `EventGeneralOverview` do front
 * (`features/events/types/event.general.types.ts`). Um fetch só alimenta os cards de recursos, a distribuição de
 * projetos (com cobertura de avaliadores) e o resumo de tarefas — o que o resto da página já tem de dado real
 * (evento, progresso, prontidão, atividades) continua vindo dos próprios endpoints.
 */

/** Janela da variação dos cards: crescimento nos últimos N dias (rolante, não mês-calendário). */
export const EVENT_GENERAL_TREND_WINDOW_DAYS = 30;

/** Total de um recurso + quanto dele nasceu na janela. */
export interface EventGeneralResourceStat {
  total: number;
  /** Criados nos últimos `EVENT_GENERAL_TREND_WINDOW_DAYS` dias (e ainda existentes). */
  added: number;
  /**
   * Crescimento % sobre o total de `N` dias atrás (`added / (total - added)`), arredondado. `null` quando não existe
   * base de comparação (o recurso nasceu inteiro dentro da janela) — o front mostra "+N novos" em vez de um %.
   */
  changePct: number | null;
}

export type EventGeneralResourceKey = "projects" | "forms" | "disciplines" | "evaluations" | "members" | "tasks";

export type EventGeneralResources = Record<EventGeneralResourceKey, EventGeneralResourceStat>;

/**
 * Onde cada projeto está. Rascunho (não publicado) é um status próprio; os publicados seguem a regra única do
 * andamento das avaliações (`resolveLiveProjectState`) — a "Geral" e a aba "Projetos" do live nunca divergem.
 * Com o evento encerrado não há mais "em avaliação"/"aguardando": o resultado é definitivo e o projeto cai em
 * `completed` (avaliado), `incomplete` (só parte das avaliações concluída) ou `not_evaluated` (nenhuma concluída).
 */
export type EventGeneralProjectStatus = "draft" | LiveProjectEvaluationState | "incomplete" | "not_evaluated";

/** Fatias da distribuição enquanto o evento está aberto. */
export const EVENT_GENERAL_OPEN_PROJECT_STATUSES: readonly EventGeneralProjectStatus[] = [
  "completed",
  "in_progress",
  "pending",
  "unassigned",
  "draft",
];

/** Fatias da distribuição depois do encerramento. */
export const EVENT_GENERAL_CLOSED_PROJECT_STATUSES: readonly EventGeneralProjectStatus[] = [
  "completed",
  "incomplete",
  "not_evaluated",
  "draft",
];

export interface EventGeneralProjectBucket {
  status: EventGeneralProjectStatus;
  count: number;
  /** Inteiro; a soma dos buckets fecha em 100 (maior resto) quando há projetos. */
  percentage: number;
}

export interface EventGeneralEvaluatorCoverage {
  /** Projetos com ao menos 1 avaliador atribuído (em qualquer vínculo). */
  covered: number;
  uncovered: number;
  total: number;
  percentage: number;
}

export interface EventGeneralProjects {
  total: number;
  distribution: EventGeneralProjectBucket[];
  evaluatorCoverage: EventGeneralEvaluatorCoverage;
}

/** Linha enxuta de tarefa pendente — só o que a seção mostra (sem assignees/populate). */
export interface EventGeneralTaskItem {
  id: string;
  title: string;
  scope: "event" | "project";
  status: "todo" | "in_progress" | "blocked";
  dueDate: string | null;
  overdue: boolean;
  /** `null` quando a tarefa não tem checklist (não há progresso honesto pra mostrar). */
  checklist: { done: number; total: number } | null;
}

export interface EventGeneralTasks {
  /** Todas as tarefas do evento (inclui concluídas/canceladas). */
  total: number;
  /** Ainda precisam de ação (todo, em andamento, bloqueada). */
  pending: number;
  /** Pendentes com prazo anterior a agora. */
  overdue: number;
  /** As mais urgentes primeiro: atrasadas e com prazo (mais antigo → mais novo), depois as sem prazo. */
  items: EventGeneralTaskItem[];
}

export interface EventGeneralOverview {
  resources: EventGeneralResources;
  projects: EventGeneralProjects;
  tasks: EventGeneralTasks;
  computedAt: string;
}

export const EVENT_GENERAL_MAX_TASK_ITEMS = 10;

export const EventGeneralQueryDto = z.object({
  /** Quantas tarefas pendentes voltam em `tasks.items`. */
  tasksLimit: z.coerce.number().int().min(1).max(EVENT_GENERAL_MAX_TASK_ITEMS).default(4),
});

export type EventGeneralQuery = z.infer<typeof EventGeneralQueryDto>;
