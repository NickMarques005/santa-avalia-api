import { z } from "zod";
import { LiveEvaluationGroup, LiveFormAssignmentGroup, LiveProjectGroup } from "./eventLiveEvaluations.dto";
import { LiveFilterTargets, LiveProjectFacets, liveIdListSchema } from "./eventLiveProjects.dto";

/**
 * Aba "Avaliações" do evento em andamento (`GET /events/:id/live/evaluations`). A MESMA hierarquia de
 * `evaluation-groups` (sessão → projeto → vínculo → avaliador), porém paginada por AVALIAÇÃO (avaliador × vínculo) e
 * com busca/filtros resolvidos aqui. Cada página traz só as linhas da sua fatia, mas todo nó (sessão, projeto, vínculo)
 * vem com `summary` calculado sobre o conjunto filtrado INTEIRO — o cabeçalho "3/12 · 2 atrasadas" fica certo mesmo
 * quando as demais linhas da sessão só chegam na página seguinte. Espelha `LiveEvaluationsPage` do front
 * (`features/events/types/event.live.evaluation.types.ts`).
 */

/** Seção da tela, na ordem de foco: em andamento → próximas → encerradas → sem sessão. */
export const LIVE_BOARD_SECTIONS = ["active", "future", "ended", "unassigned"] as const;
export type LiveBoardSection = (typeof LIVE_BOARD_SECTIONS)[number];

/** "mine" = só as avaliações do próprio usuário. */
export type LiveEvaluationsScope = "mine" | "all";

/**
 * open = ainda respondíveis (agendada/disponível/atrasada/em andamento); completed = enviadas que contam na nota;
 * discarded = enviadas e descartadas da consolidação; notDone = encerrou sem resposta (não avaliada/não compareceu).
 */
export const LIVE_EVALUATION_STATUS_FILTERS = ["open", "overdue", "completed", "discarded", "notDone"] as const;
export type LiveEvaluationStatusFilter = (typeof LIVE_EVALUATION_STATUS_FILTERS)[number];

/** Valor de `sessionId` que filtra o bucket "sem sessão". */
export const LIVE_BOARD_UNASSIGNED_SESSION_ID = "unassigned";

export const LIVE_EVALUATIONS_PAGE_SIZE = 50;

/** Contagem de avaliações (avaliador × vínculo) de um nó. Vínculo sem avaliador não conta. */
export interface LiveEvaluationCounts {
  total: number;
  completed: number;
  /** Finalizadas sem nota (não compareceu / não avaliado): fecham o progresso, mas não contam como concluídas. */
  noGrade: number;
  overdue: number;
  inProgress: number;
}

export interface LiveBoardFormAssignment extends LiveFormAssignmentGroup {
  /** Do vínculo inteiro — `evaluators` traz só as linhas desta página. */
  summary: LiveEvaluationCounts;
}

export interface LiveBoardProject extends Omit<LiveProjectGroup, "formAssignments"> {
  summary: LiveEvaluationCounts;
  /** Vínculos do projeto no conjunto filtrado inteiro — `formAssignments` traz só os que caem nesta página. */
  formAssignmentCount: number;
  formAssignments: LiveBoardFormAssignment[];
}

export interface LiveBoardGroup extends Omit<LiveEvaluationGroup, "projects"> {
  section: LiveBoardSection;
  summary: LiveEvaluationCounts;
  projects: LiveBoardProject[];
}

export interface LiveEvaluationsPage {
  /** Em ordem de exibição; só com as linhas desta página. */
  groups: LiveBoardGroup[];
  /** Linhas (avaliações) do conjunto já filtrado — base da paginação. */
  total: number;
  page: number;
  pageSize: number;
  /** Instante usado para classificar sessões/status; o cliente o reenvia nas páginas seguintes (ordem estável). */
  asOf: string;
  /** Quantas sessões (grupos) há em cada seção, já com os filtros. */
  sectionCounts: Record<LiveBoardSection, number>;
  /** Descrevem o ESCOPO (Minhas/Todas), não os filtros refinados — não "encolhem" ao filtrar. */
  facets: LiveProjectFacets;
  /** false = só enxerga as próprias avaliações (`scope=all` é tratado como `mine`) — o front esconde o seletor. */
  canViewAll: boolean;
  targets: LiveFilterTargets;
}

export const LiveEvaluationsQueryDto = z.object({
  scope: z.enum(["mine", "all"]).default("all"),
  search: z.string().trim().max(100).optional(),
  status: z.enum(LIVE_EVALUATION_STATUS_FILTERS).optional(),
  disciplineId: z.string().trim().min(1).optional(),
  sessionId: liveIdListSchema,
  projectId: liveIdListSchema,
  evaluationId: z.string().trim().min(1).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(LIVE_EVALUATIONS_PAGE_SIZE).default(LIVE_EVALUATIONS_PAGE_SIZE),
  asOf: z.string().datetime().optional(),
});

export type LiveEvaluationsQuery = z.infer<typeof LiveEvaluationsQueryDto>;
