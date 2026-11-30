import type { EvaluationStatus } from "@domains/evaluations/models/evaluation.model.types";

/**
 * Seção do topo de "Minhas Avaliações" (`GET /evaluations/mine/section`) — sempre escopada ao próprio avaliador.
 * Precedência: live > upcoming > done > empty; calculada a cada leitura (o relógio anda, nenhum job muda isso).
 */
export type MyEvaluationsSectionState = "live" | "upcoming" | "done" | "empty";

export interface MyEvaluationsSectionItem {
  id: string;
  projectName: string | null;
  projectImageUrl: string | null;
  formTitle: string | null;
  eventId: string;
  eventName: string | null;
  /** Status efetivo agora (`scheduled`/`available` derivados da janela da sessão). */
  status: EvaluationStatus;
  answeredCount: number;
  questionsTotal: number;
  /** Abertura: início da sessão, senão o agendamento, senão o início do evento. */
  startsAt: string | null;
  /** Fim da janela da sessão (quando houver). */
  endsAt: string | null;
  /** Prazo final: fim vigente do evento. */
  deadlineAt: string | null;
  sessionTitle: string | null;
  sessionLocation: string | null;
  /** Só em concluídas (último `updatedAt`). */
  submittedAt: string | null;
}

export interface MyEvaluationsSectionKpis {
  /** live: avaliações abertas agora (em andamento + disponíveis). */
  openNowCount: number;
  /** live: menor prazo entre as abertas. */
  nextDeadlineAt: string | null;
  /** live: progresso no evento da avaliação principal. */
  mainEventProgress: { completed: number; total: number } | null;
  /** upcoming: agendadas que abrem nos próximos 7 dias. */
  next7dCount: number;
  /** upcoming: projetos distintos entre as agendadas. */
  upcomingProjectsCount: number;
  /** done: projetos / eventos distintos entre as concluídas. */
  completedProjectsCount: number;
  completedEventsCount: number;
  lastSubmitted: { at: string; projectName: string | null; eventName: string | null } | null;
  /**
   * done: balanço do evento mais recente (maior fim vigente). Escopo de um evento só, para avaliações perdidas de
   * eventos antigos não virarem uma pendência eterna no topo. `missed` = não concluídas (nada mais é pendente no done).
   */
  lastEvent: { eventId: string; eventName: string | null; completed: number; total: number; missed: number } | null;
}

export interface MyEvaluationsSection {
  state: MyEvaluationsSectionState;
  /** Todas as avaliações do usuário em eventos (descartadas fora) e quantas já foram concluídas. */
  counts: { total: number; completed: number };
  /** live: a avaliação em foco; upcoming: a próxima; done/empty: `null`. */
  main: MyEvaluationsSectionItem | null;
  /** live: fila (outras abertas + agendadas); upcoming: próximas agendadas (inclui a principal); done: últimas enviadas. */
  items: MyEvaluationsSectionItem[];
  kpis: MyEvaluationsSectionKpis;
}
