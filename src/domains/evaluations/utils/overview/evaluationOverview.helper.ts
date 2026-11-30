import { isEventFinished } from "@app-types/features/event/event.structure.types";
import { DateTime } from "luxon";
import { EvaluationStatus } from "@app-types/models/evaluation.model.types";
import { DEFAULT_EVENT_TIMEZONE } from "@domains/events/helpers/effectiveEventDates.helper";
import {
  EvaluationOverviewBannerItem,
  OverviewActivityPoint,
  OverviewBannerPhase,
  OverviewBannerSegments,
  OverviewEventBar,
  OverviewInsight,
  OverviewPeriod,
  OverviewScope,
  OverviewScoreBucket,
  OverviewSparkPoint,
} from "../../dtos/evaluationOverview.dto";

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;

/** Prazo curto: avaliação aberta num evento que termina em até 24h é "em risco". */
export const AT_RISK_WINDOW_MS = 24 * HOUR_MS;
/** Eventos que terminaram/começam em até 3 dias entram no banner. */
export const BANNER_WINDOW_MS = 3 * DAY_MS;
/** "Avaliador ativo" = com avaliação em andamento ou que enviou alguma nas últimas 24h. */
export const ACTIVE_EVALUATOR_WINDOW_MS = 24 * HOUR_MS;
/** Nº mínimo de notas do evento no período para ele entrar no insight de desvio da média. */
export const MIN_SCORES_FOR_EVENT_GAP = 3;
/** Desvio (em pontos percentuais) a partir do qual um evento vira insight. */
export const EVENT_SCORE_GAP_POINTS = 10;

const MAX_BUCKETS = 36;
const MAX_EVENT_BARS = 8;
const SCORE_BUCKET_SIZE = 10;

const OPEN_STATUSES: EvaluationStatus[] = ["scheduled", "available", "in_progress"];
const NOT_STARTED_STATUSES: EvaluationStatus[] = ["scheduled", "available"];
const CLOSED_WITHOUT_GRADE_STATUSES: EvaluationStatus[] = ["no_show", "not_evaluated"];

/** Linha enxuta de avaliação (descartadas já ficam de fora na consulta). */
export interface OverviewEvaluationRow {
  eventId: string;
  evaluatorId: string;
  status: EvaluationStatus;
  createdAt: Date;
  /** Para avaliação `completed` é a data de envio (mesma convenção da consolidação). */
  updatedAt: Date;
  finalPercentage: number | null;
}

export interface OverviewEventInfo {
  id: string;
  name: string;
  status: string;
  /** Fim vigente do evento. */
  endsAt: Date | null;
  scope: OverviewScope;
}

const isNumber = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
const round1 = (value: number) => Math.round(value * 10) / 10;
const isOpen = (row: OverviewEvaluationRow) => OPEN_STATUSES.includes(row.status);
const isSubmitted = (row: OverviewEvaluationRow) => row.status === "completed";
const ms = (date: Date) => date.getTime();

// ── Banner ───────────────────────────────────────────────────────────────────

/** Fase do evento para o banner, ou `null` quando ele não entra (rascunho, cancelado, fora da janela de 3 dias). */
export const resolveBannerPhase = (
  event: { status: string; startsAt: Date | null; endedAt: Date | null },
  now: Date,
): OverviewBannerPhase | null => {
  const nowMs = ms(now);
  if (event.status === "in_progress") return "in_progress";
  if (isEventFinished(event.status)) {
    return event.endedAt && nowMs - ms(event.endedAt) <= BANNER_WINDOW_MS && nowMs >= ms(event.endedAt) ? "ended" : null;
  }
  if (event.status === "upcoming") {
    return event.startsAt && ms(event.startsAt) - nowMs <= BANNER_WINDOW_MS && ms(event.startsAt) >= nowMs ? "upcoming" : null;
  }
  return null;
};

export const computeSegments = (rows: OverviewEvaluationRow[]): OverviewBannerSegments => {
  const count = (statuses: EvaluationStatus[]) => rows.filter((row) => statuses.includes(row.status)).length;
  return {
    completed: count(["completed"]),
    inProgress: count(["in_progress"]),
    notStarted: count(NOT_STARTED_STATUSES),
    closedWithoutGrade: count(CLOSED_WITHOUT_GRADE_STATUSES),
  };
};

/** Avaliações abertas com prazo curto: só vale para evento em andamento ainda dentro do prazo. */
export const countAtRisk = (event: OverviewEventInfo, rows: OverviewEvaluationRow[], now: Date): number => {
  if (event.status !== "in_progress" || !event.endsAt) return 0;
  const left = ms(event.endsAt) - ms(now);
  return left > 0 && left <= AT_RISK_WINDOW_MS ? rows.filter(isOpen).length : 0;
};

/** Avaliações abertas num evento ainda em andamento cujo prazo já passou. */
export const countOverdue = (event: OverviewEventInfo, rows: OverviewEvaluationRow[], now: Date): number =>
  event.status === "in_progress" && event.endsAt && ms(event.endsAt) <= ms(now) ? rows.filter(isOpen).length : 0;

export const countActiveEvaluators = (rows: OverviewEvaluationRow[], now: Date): number => {
  const since = ms(now) - ACTIVE_EVALUATOR_WINDOW_MS;
  const ids = new Set<string>();
  for (const row of rows) {
    if (row.status === "in_progress" || (isSubmitted(row) && ms(row.updatedAt) >= since)) ids.add(row.evaluatorId);
  }
  return ids.size;
};

export interface BannerEventInput {
  event: OverviewEventInfo;
  slug: string;
  imageUrl: string | null;
  startsAt: Date | null;
  phase: OverviewBannerPhase;
}

export const buildBannerItem = (input: BannerEventInput, rows: OverviewEvaluationRow[], now: Date): EvaluationOverviewBannerItem => {
  const { event } = input;
  const segments = computeSegments(rows);
  const total = rows.length;
  return {
    eventId: event.id,
    slug: input.slug,
    name: event.name,
    imageUrl: input.imageUrl,
    phase: input.phase,
    scope: event.scope,
    startsAt: input.startsAt?.toISOString() ?? null,
    endsAt: event.endsAt?.toISOString() ?? null,
    total,
    completedCount: segments.completed,
    pendingCount: segments.inProgress + segments.notStarted,
    segments,
    // Sem nota (no_show/not_evaluated) é avaliação resolvida: conta no progresso, como no live (summarizeLiveWork).
    progressPct: total > 0 ? Math.round(((segments.completed + segments.closedWithoutGrade) / total) * 100) : 0,
    atRiskCount: countAtRisk(event, rows, now),
    activeEvaluatorsCount: event.scope === "all" ? countActiveEvaluators(rows, now) : null,
  };
};

/** Em andamento primeiro (o que mais urge), depois os que começam em breve, depois os recém-encerrados. */
const PHASE_ORDER: Record<OverviewBannerPhase, number> = { in_progress: 0, upcoming: 1, ended: 2 };
export const sortBannerItems = (items: EvaluationOverviewBannerItem[]): EvaluationOverviewBannerItem[] =>
  [...items].sort((a, b) => {
    if (a.phase !== b.phase) return PHASE_ORDER[a.phase] - PHASE_ORDER[b.phase];
    const endA = a.endsAt ? Date.parse(a.endsAt) : Infinity;
    const endB = b.endsAt ? Date.parse(b.endsAt) : Infinity;
    return endA - endB;
  });

// ── Período e intervalos ─────────────────────────────────────────────────────

export type Granularity = "day" | "week" | "month";

export interface PeriodRange {
  from: Date;
  to: Date;
  /** Início da janela anterior (de mesmo tamanho); `null` em "all". */
  previousFrom: Date | null;
  granularity: Granularity;
}

const PERIOD_DAYS: Record<Exclude<OverviewPeriod, "all">, number> = { "7d": 7, "30d": 30, semester: 182 };

/** Janelas ancoradas em dias de calendário (fuso do evento) — "30 dias" são 30 dias contando hoje. */
export const resolvePeriodRange = (period: OverviewPeriod, now: Date, earliest: Date | null): PeriodRange => {
  const today = DateTime.fromJSDate(now, { zone: DEFAULT_EVENT_TIMEZONE }).startOf("day");

  if (period === "all") {
    const first = earliest ? DateTime.fromJSDate(earliest, { zone: DEFAULT_EVENT_TIMEZONE }).startOf("day") : today.minus({ days: 29 });
    const spanDays = Math.max(1, Math.round(today.diff(first, "days").days) + 1);
    return { from: first.toJSDate(), to: now, previousFrom: null, granularity: spanDays <= 31 ? "day" : spanDays <= 200 ? "week" : "month" };
  }

  const days = PERIOD_DAYS[period];
  const from = today.minus({ days: days - 1 });
  return {
    from: from.toJSDate(),
    to: now,
    previousFrom: from.minus({ days }).toJSDate(),
    granularity: days <= 31 ? "day" : "week",
  };
};

/** Inícios dos intervalos que cobrem `[from, to]` (o último é parcial). No máximo `MAX_BUCKETS`, mantendo os mais recentes. */
export const buildBucketStarts = (range: Pick<PeriodRange, "from" | "to" | "granularity">): Date[] => {
  const unit = range.granularity === "day" ? "day" : range.granularity === "week" ? "week" : "month";
  let cursor = DateTime.fromJSDate(range.from, { zone: DEFAULT_EVENT_TIMEZONE }).startOf(unit);
  const starts: Date[] = [];
  while (cursor.toMillis() <= ms(range.to)) {
    starts.push(cursor.toJSDate());
    cursor = cursor.plus({ [`${unit}s`]: 1 });
  }
  return starts.slice(-MAX_BUCKETS);
};

const bucketEnd = (starts: Date[], index: number, to: Date): Date => (index + 1 < starts.length ? starts[index + 1] : to);

const bucketIndexOf = (starts: Date[], at: Date): number => {
  for (let i = starts.length - 1; i >= 0; i--) if (ms(at) >= ms(starts[i])) return i;
  return -1;
};

// ── KPIs de tendência ────────────────────────────────────────────────────────

/** Taxa de conclusão (0–100) acumulada até `asOf`: enviadas ÷ geradas, só com o que existia/já tinha sido enviado até lá. */
export const completionRateAsOf = (rows: OverviewEvaluationRow[], asOf: Date): number | null => {
  let generated = 0;
  let completed = 0;
  for (const row of rows) {
    if (ms(row.createdAt) > ms(asOf)) continue;
    generated++;
    if (isSubmitted(row) && ms(row.updatedAt) <= ms(asOf)) completed++;
  }
  return generated > 0 ? round1((completed / generated) * 100) : null;
};

const delta = (value: number | null, previous: number | null) => (value !== null && previous !== null ? round1(value - previous) : null);

export const computeCompletionRateKpi = (rows: OverviewEvaluationRow[], range: PeriodRange) => {
  const starts = buildBucketStarts(range);
  const value = completionRateAsOf(rows, range.to);
  // Fim da janela anterior = instante antes do início da atual.
  const previous = range.previousFrom ? completionRateAsOf(rows, new Date(ms(range.from) - 1)) : null;
  const spark: OverviewSparkPoint[] = starts.map((start, i) => ({
    at: start.toISOString(),
    value: completionRateAsOf(rows, bucketEnd(starts, i, range.to)),
  }));
  return { value, previous, delta: delta(value, previous), spark };
};

const submittedScores = (rows: OverviewEvaluationRow[], from: Date, to: Date): { at: Date; score: number }[] =>
  rows
    .filter((row) => isSubmitted(row) && isNumber(row.finalPercentage) && ms(row.updatedAt) >= ms(from) && ms(row.updatedAt) <= ms(to))
    .map((row) => ({ at: row.updatedAt, score: row.finalPercentage as number }));

const mean = (values: number[]): number | null => (values.length > 0 ? round1(values.reduce((sum, v) => sum + v, 0) / values.length) : null);

/** Desvio padrão amostral; `null` com menos de 2 notas (não há dispersão para mostrar). */
const sampleStdDev = (values: number[]): number | null => {
  if (values.length < 2) return null;
  const avg = values.reduce((sum, v) => sum + v, 0) / values.length;
  return round1(Math.sqrt(values.reduce((sum, v) => sum + (v - avg) ** 2, 0) / (values.length - 1)));
};

export const computeAverageScoreKpi = (rows: OverviewEvaluationRow[], range: PeriodRange) => {
  const starts = buildBucketStarts(range);
  const current = submittedScores(rows, range.from, range.to);
  const values = current.map((item) => item.score);
  const value = mean(values);
  const previous = range.previousFrom
    ? mean(submittedScores(rows, range.previousFrom, new Date(ms(range.from) - 1)).map((item) => item.score))
    : null;

  const perBucket: number[][] = starts.map(() => []);
  for (const item of current) {
    const index = bucketIndexOf(starts, item.at);
    if (index >= 0) perBucket[index].push(item.score);
  }

  return {
    value,
    previous,
    delta: delta(value, previous),
    spark: starts.map((start, i) => ({ at: start.toISOString(), value: mean(perBucket[i]) })),
    stdDev: sampleStdDev(values),
    sampleSize: values.length,
  };
};

// ── Gráfico ──────────────────────────────────────────────────────────────────

export const computeActivity = (rows: OverviewEvaluationRow[], range: PeriodRange): OverviewActivityPoint[] => {
  const starts = buildBucketStarts(range);
  const counts = starts.map(() => 0);
  for (const item of submissionDates(rows, range.from, range.to)) {
    const index = bucketIndexOf(starts, item);
    if (index >= 0) counts[index]++;
  }
  let cumulative = 0;
  return starts.map((start, i) => {
    cumulative += counts[i];
    return { at: start.toISOString(), completed: counts[i], cumulative };
  });
};

/** Datas de envio no período — inclui avaliações sem nota (formulário sem nota também é trabalho concluído). */
const submissionDates = (rows: OverviewEvaluationRow[], from: Date, to: Date): Date[] =>
  rows.filter((row) => isSubmitted(row) && ms(row.updatedAt) >= ms(from) && ms(row.updatedAt) <= ms(to)).map((row) => row.updatedAt);

export const computeEventBars = (
  rows: OverviewEvaluationRow[],
  events: OverviewEventInfo[],
  range: PeriodRange,
): OverviewEventBar[] => {
  const byEvent = new Map<string, OverviewEvaluationRow[]>();
  for (const row of rows) {
    const list = byEvent.get(row.eventId);
    if (list) list.push(row);
    else byEvent.set(row.eventId, [row]);
  }

  return events
    .map((event) => {
      const list = byEvent.get(event.id) ?? [];
      const active =
        event.status === "in_progress" || submissionDates(list, range.from, range.to).length > 0;
      return { event, list, active };
    })
    .filter(({ list, active }) => active && list.length > 0)
    .map(({ event, list }) => ({
      eventId: event.id,
      name: event.name,
      completed: list.filter(isSubmitted).length,
      total: list.length,
    }))
    .sort((a, b) => b.total - a.total)
    .slice(0, MAX_EVENT_BARS);
};

export const computeScoreBuckets = (rows: OverviewEvaluationRow[], range: PeriodRange): OverviewScoreBucket[] => {
  const size = SCORE_BUCKET_SIZE;
  const buckets: OverviewScoreBucket[] = Array.from({ length: 100 / size }, (_, i) => ({ from: i * size, to: (i + 1) * size, count: 0 }));
  for (const { score } of submittedScores(rows, range.from, range.to)) {
    const index = Math.min(buckets.length - 1, Math.max(0, Math.floor(score / size)));
    buckets[index].count++;
  }
  return buckets;
};

// ── Insights ─────────────────────────────────────────────────────────────────

const SEVERITY_ORDER = { critical: 0, warning: 1, info: 2 } as const;
const MAX_INSIGHTS = 2;
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const pt1 = (value: number) => value.toFixed(1).replace(".", ",");

export interface InsightInput {
  atRisk: number;
  overdue: number;
  assignmentsWithoutEvaluator: number;
  rows: OverviewEvaluationRow[];
  events: OverviewEventInfo[];
  range: PeriodRange;
}

/** Evento cuja nota média no período mais se afasta da média geral (≥ 10 pontos percentuais, com amostra mínima). */
const findEventScoreGap = ({ rows, events, range }: Pick<InsightInput, "rows" | "events" | "range">) => {
  const all = submittedScores(rows, range.from, range.to);
  const overall = mean(all.map((item) => item.score));
  if (overall === null) return null;

  const eventById = new Map(events.map((event) => [event.id, event]));
  const scoresByEvent = new Map<string, number[]>();
  for (const row of rows) {
    if (!isSubmitted(row) || !isNumber(row.finalPercentage) || ms(row.updatedAt) < ms(range.from) || ms(row.updatedAt) > ms(range.to)) continue;
    const list = scoresByEvent.get(row.eventId);
    if (list) list.push(row.finalPercentage);
    else scoresByEvent.set(row.eventId, [row.finalPercentage]);
  }

  let best: { event: OverviewEventInfo; gap: number } | null = null;
  for (const [eventId, scores] of scoresByEvent) {
    const event = eventById.get(eventId);
    const eventMean = mean(scores);
    if (!event || eventMean === null || scores.length < MIN_SCORES_FOR_EVENT_GAP) continue;
    const gap = round1(eventMean - overall);
    if (Math.abs(gap) >= EVENT_SCORE_GAP_POINTS && (!best || Math.abs(gap) > Math.abs(best.gap))) best = { event, gap };
  }
  return best;
};

export const deriveOverviewInsights = (input: InsightInput): OverviewInsight[] => {
  const insights: OverviewInsight[] = [];

  if (input.overdue > 0) {
    insights.push({
      id: "overdue",
      code: "overdue",
      severity: "critical",
      message: `${plural(input.overdue, "avaliação atrasada", "avaliações atrasadas")} — o prazo do evento já passou`,
      data: { count: input.overdue },
    });
  }
  if (input.atRisk > 0) {
    insights.push({
      id: "due_soon",
      code: "due_soon",
      severity: "warning",
      message: `${plural(input.atRisk, "avaliação vence", "avaliações vencem")} em menos de 24h`,
      data: { count: input.atRisk },
    });
  }
  if (input.assignmentsWithoutEvaluator > 0) {
    insights.push({
      id: "without_evaluator",
      code: "without_evaluator",
      severity: "warning",
      message: `${plural(input.assignmentsWithoutEvaluator, "vínculo sem avaliador", "vínculos sem avaliador")}`,
      data: { count: input.assignmentsWithoutEvaluator },
    });
  }

  const gap = findEventScoreGap(input);
  if (gap) {
    const points = Math.abs(gap.gap) / 10; // pontos na escala 0–10
    insights.push({
      id: `event_score_gap:${gap.event.id}`,
      code: "event_score_gap",
      severity: "info",
      message: `${gap.event.name}: nota ${pt1(points)} ${gap.gap < 0 ? "abaixo" : "acima"} da média`,
      data: { eventId: gap.event.id, gapPoints: gap.gap },
    });
  }

  return insights.sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity]).slice(0, MAX_INSIGHTS);
};
