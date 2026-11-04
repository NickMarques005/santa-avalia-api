import { z } from "zod";

/**
 * Visão geral das avaliações (`/evaluations/overview/*`) — agregado de TODOS os avaliadores dos eventos do usuário, não
 * só das avaliações dele. Quem não gerencia o evento (`canViewAllLiveEvaluations`) entra apenas com as próprias
 * avaliações (`scope: "mine"`), para o agregado nunca expor o andamento/nota de outros avaliadores.
 */

export const OVERVIEW_PERIODS = ["7d", "30d", "semester", "all"] as const;
export type OverviewPeriod = (typeof OVERVIEW_PERIODS)[number];

export const EvaluationOverviewQueryDto = z.object({
  period: z.enum(OVERVIEW_PERIODS).default("30d"),
});
export type EvaluationOverviewQuery = z.infer<typeof EvaluationOverviewQueryDto>;

export type OverviewScope = "all" | "mine";
/** Recorte agregado: `mixed` = o usuário gerencia alguns eventos do recorte e só participa de outros. */
export type OverviewAggregateScope = OverviewScope | "mixed";

// ── Banner ───────────────────────────────────────────────────────────────────

/** `upcoming` = começa em até 3 dias; `in_progress` = em andamento; `ended` = terminou há até 3 dias. */
export type OverviewBannerPhase = "upcoming" | "in_progress" | "ended";

/** Partição das avaliações (descartadas ficam de fora): soma = `total`. */
export interface OverviewBannerSegments {
  completed: number;
  inProgress: number;
  /** `scheduled` + `available` — ainda sem nenhuma resposta. */
  notStarted: number;
  /** `no_show` + `not_evaluated`. */
  closedWithoutGrade: number;
}

export interface EvaluationOverviewBannerItem {
  eventId: string;
  slug: string;
  name: string;
  imageUrl: string | null;
  phase: OverviewBannerPhase;
  scope: OverviewScope;
  startsAt: string | null;
  /** Fim vigente (o prorrogado quando posterior ao previsto). */
  endsAt: string | null;
  total: number;
  completedCount: number;
  /** Abertas = não iniciadas + em andamento. */
  pendingCount: number;
  segments: OverviewBannerSegments;
  progressPct: number;
  /** Abertas com prazo em menos de 24h (só evento em andamento). */
  atRiskCount: number;
  /** `null` quando `scope = "mine"` — quantos avaliam é informação de gestão. */
  activeEvaluatorsCount: number | null;
}

export interface EvaluationOverviewBannerResponse {
  items: EvaluationOverviewBannerItem[];
  generatedAt: string;
}

// ── Stats (KPIs) ─────────────────────────────────────────────────────────────

export interface OverviewSparkPoint {
  /** Início do intervalo (ISO). */
  at: string;
  value: number | null;
}

export interface OverviewTrendKpi {
  /** `null` = sem dados no período. */
  value: number | null;
  /** Mesmo cálculo na janela anterior; `null` no período "all" ou sem dados. */
  previous: number | null;
  /** `value - previous` (pontos percentuais na taxa; pontos de nota na média). `null` se faltar um dos lados. */
  delta: number | null;
  spark: OverviewSparkPoint[];
}

export interface EvaluationOverviewStatsResponse {
  period: OverviewPeriod;
  range: { from: string; to: string };
  scope: OverviewAggregateScope;
  /** Taxa de conclusão acumulada (0–100): concluídas ÷ geradas até o fim da janela. */
  completionRate: OverviewTrendKpi;
  /** Nota média das avaliações enviadas (0–100, `finalPercentage`) e o desvio padrão no período. */
  averageScore: OverviewTrendKpi & { stdDev: number | null; sampleSize: number };
  attention: {
    total: number;
    atRisk: number;
    overdue: number;
    /** Avaliações sinalizadas como outlier na consolidação dos eventos em andamento. */
    outliers: number;
  };
  /** `null` quando o usuário não gerencia nenhum evento do recorte (cobertura é informação de gestão). */
  coverage: { pct: number; assignmentsTotal: number; assignmentsWithoutEvaluator: number } | null;
  generatedAt: string;
}

// ── Chart ────────────────────────────────────────────────────────────────────

export interface OverviewActivityPoint {
  /** Início do intervalo (ISO). */
  at: string;
  completed: number;
  cumulative: number;
}

export interface OverviewEventBar {
  eventId: string;
  name: string;
  completed: number;
  total: number;
}

export interface OverviewScoreBucket {
  /** Faixa `[from, to)` em % (a última inclui 100). */
  from: number;
  to: number;
  count: number;
}

export type OverviewInsightCode = "due_soon" | "overdue" | "without_evaluator" | "event_score_gap";
export type OverviewInsightSeverity = "critical" | "warning" | "info";

export interface OverviewInsight {
  /** Estável entre leituras (mesma condição = mesmo id). */
  id: string;
  code: OverviewInsightCode;
  severity: OverviewInsightSeverity;
  /** Texto pronto em pt-BR; `data` leva os números/ids para o front montar links. */
  message: string;
  data: Record<string, string | number | null>;
}

export interface EvaluationOverviewChartResponse {
  period: OverviewPeriod;
  range: { from: string; to: string };
  scope: OverviewAggregateScope;
  /** `day` | `week` | `month` — largura de cada ponto de `activity`. */
  granularity: "day" | "week" | "month";
  activity: OverviewActivityPoint[];
  byEvent: OverviewEventBar[];
  scores: { average: number | null; buckets: OverviewScoreBucket[] };
  /** No máximo 2, do mais grave ao menos grave. */
  insights: OverviewInsight[];
  generatedAt: string;
}
