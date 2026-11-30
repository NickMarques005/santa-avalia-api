import { describe, expect, it } from "vitest";
import {
  OverviewEvaluationRow,
  OverviewEventInfo,
  buildBannerItem,
  buildBucketStarts,
  computeActivity,
  computeAverageScoreKpi,
  computeCompletionRateKpi,
  computeEventBars,
  computeScoreBuckets,
  countActiveEvaluators,
  countAtRisk,
  countOverdue,
  deriveOverviewInsights,
  resolveBannerPhase,
  resolvePeriodRange,
} from "./evaluationOverview.helper";

const NOW = new Date("2026-10-06T15:00:00.000Z"); // 12:00 em São Paulo
const hoursFromNow = (hours: number) => new Date(NOW.getTime() + hours * 3_600_000);
const daysAgo = (days: number) => hoursFromNow(-24 * days);

const row = (overrides: Partial<OverviewEvaluationRow> = {}): OverviewEvaluationRow => ({
  eventId: "e1",
  evaluatorId: "u1",
  status: "available",
  createdAt: daysAgo(40),
  updatedAt: daysAgo(40),
  finalPercentage: null,
  ...overrides,
});

const submitted = (daysBefore: number, pct: number | null, overrides: Partial<OverviewEvaluationRow> = {}) =>
  row({ status: "completed", updatedAt: daysAgo(daysBefore), finalPercentage: pct, ...overrides });

const event = (overrides: Partial<OverviewEventInfo> = {}): OverviewEventInfo => ({
  id: "e1",
  name: "Feira",
  status: "in_progress",
  endsAt: hoursFromNow(10),
  scope: "all",
  ...overrides,
});

describe("resolveBannerPhase", () => {
  it("em andamento sempre entra", () => {
    expect(resolveBannerPhase({ status: "in_progress", startsAt: null, endedAt: null }, NOW)).toBe("in_progress");
  });

  it("encerrado entra por 3 dias; depois some", () => {
    expect(resolveBannerPhase({ status: "completed", startsAt: null, endedAt: daysAgo(2) }, NOW)).toBe("ended");
    expect(resolveBannerPhase({ status: "completed", startsAt: null, endedAt: daysAgo(4) }, NOW)).toBeNull();
    expect(resolveBannerPhase({ status: "completed", startsAt: null, endedAt: null }, NOW)).toBeNull();
  });

  it("agendado entra quando começa em até 3 dias", () => {
    expect(resolveBannerPhase({ status: "upcoming", startsAt: hoursFromNow(48), endedAt: null }, NOW)).toBe("upcoming");
    expect(resolveBannerPhase({ status: "upcoming", startsAt: hoursFromNow(24 * 5), endedAt: null }, NOW)).toBeNull();
    expect(resolveBannerPhase({ status: "upcoming", startsAt: hoursFromNow(-1), endedAt: null }, NOW)).toBeNull();
  });

  it("rascunho e cancelado ficam de fora", () => {
    expect(resolveBannerPhase({ status: "draft", startsAt: hoursFromNow(1), endedAt: null }, NOW)).toBeNull();
    expect(resolveBannerPhase({ status: "cancelled", startsAt: null, endedAt: daysAgo(1) }, NOW)).toBeNull();
  });
});

describe("buildBannerItem", () => {
  const rows = [
    submitted(2, 80),
    submitted(0.1, 90, { evaluatorId: "u2" }),
    row({ status: "in_progress", evaluatorId: "u3" }),
    row({ status: "available", evaluatorId: "u4" }),
    row({ status: "scheduled" }),
    row({ status: "no_show" }),
  ];

  it("particiona as avaliações e deriva progresso/pendentes", () => {
    const item = buildBannerItem(
      { event: event({ endsAt: hoursFromNow(5) }), slug: "feira", imageUrl: null, startsAt: daysAgo(1), phase: "in_progress" },
      rows,
      NOW,
    );
    expect(item.segments).toEqual({ completed: 2, inProgress: 1, notStarted: 2, closedWithoutGrade: 1 });
    expect(item.total).toBe(6);
    expect(item.pendingCount).toBe(3);
    expect(item.progressPct).toBe(50); // 2 concluídas + 1 sem nota de 6
    expect(item.atRiskCount).toBe(3); // prazo em 5h → todas as abertas
    expect(item.activeEvaluatorsCount).toBe(2); // u2 (enviou há <24h) e u3 (em andamento); u1 enviou há 2 dias
  });

  it("escopo 'mine' não revela quantos avaliam", () => {
    const item = buildBannerItem(
      { event: event({ scope: "mine" }), slug: "feira", imageUrl: null, startsAt: null, phase: "in_progress" },
      rows,
      NOW,
    );
    expect(item.activeEvaluatorsCount).toBeNull();
  });
});

describe("prazo curto / atrasadas / avaliadores ativos", () => {
  const open = [row({ status: "available" }), row({ status: "in_progress" }), submitted(1, 70)];

  it("em risco: prazo em até 24h, só abertas", () => {
    expect(countAtRisk(event({ endsAt: hoursFromNow(23) }), open, NOW)).toBe(2);
    expect(countAtRisk(event({ endsAt: hoursFromNow(25) }), open, NOW)).toBe(0);
    expect(countAtRisk(event({ endsAt: hoursFromNow(-1) }), open, NOW)).toBe(0);
    expect(countAtRisk(event({ status: "completed", endsAt: hoursFromNow(1) }), open, NOW)).toBe(0);
  });

  it("atrasadas: prazo passou com o evento ainda em andamento", () => {
    expect(countOverdue(event({ endsAt: hoursFromNow(-1) }), open, NOW)).toBe(2);
    expect(countOverdue(event({ endsAt: hoursFromNow(1) }), open, NOW)).toBe(0);
    expect(countOverdue(event({ status: "completed", endsAt: hoursFromNow(-1) }), open, NOW)).toBe(0);
  });

  it("avaliador ativo: em andamento ou enviou nas últimas 24h, sem repetir", () => {
    const rows = [
      row({ status: "in_progress", evaluatorId: "a" }),
      row({ status: "in_progress", evaluatorId: "a" }),
      submitted(0.5, 80, { evaluatorId: "b" }),
      submitted(3, 80, { evaluatorId: "c" }),
    ];
    expect(countActiveEvaluators(rows, NOW)).toBe(2);
  });
});

describe("resolvePeriodRange / buildBucketStarts", () => {
  it("30d = 30 dias de calendário contando hoje, com janela anterior de mesmo tamanho", () => {
    const range = resolvePeriodRange("30d", NOW, null);
    expect(range.granularity).toBe("day");
    expect(buildBucketStarts(range)).toHaveLength(30);
    expect(range.previousFrom).not.toBeNull();
    expect(range.from.getTime() - (range.previousFrom as Date).getTime()).toBe(30 * 86_400_000);
  });

  it("7d = 7 pontos diários", () => {
    expect(buildBucketStarts(resolvePeriodRange("7d", NOW, null))).toHaveLength(7);
  });

  it("semestre agrupa por semana", () => {
    const range = resolvePeriodRange("semester", NOW, null);
    expect(range.granularity).toBe("week");
    expect(buildBucketStarts(range).length).toBeGreaterThanOrEqual(26);
  });

  it("'all' parte da primeira avaliação, sem janela anterior, e limita os pontos", () => {
    const range = resolvePeriodRange("all", NOW, daysAgo(900));
    expect(range.previousFrom).toBeNull();
    expect(range.granularity).toBe("month");
    expect(buildBucketStarts(range).length).toBeLessThanOrEqual(36);
  });
});

describe("computeCompletionRateKpi", () => {
  it("taxa acumulada hoje vs. no início da janela, em pontos percentuais", () => {
    const range = resolvePeriodRange("30d", NOW, null);
    const rows = [
      submitted(35, 80), // enviada antes da janela
      submitted(5, 80), // enviada dentro
      submitted(2, 80), // enviada dentro
      row({ status: "available" }),
    ];
    const kpi = computeCompletionRateKpi(rows, range);
    expect(kpi.value).toBe(75);
    expect(kpi.previous).toBe(25);
    expect(kpi.delta).toBe(50);
    expect(kpi.spark).toHaveLength(30);
    expect(kpi.spark[kpi.spark.length - 1].value).toBe(75);
  });

  it("não conta avaliação criada depois do instante, e 'all' não tem comparação", () => {
    const range = resolvePeriodRange("all", NOW, daysAgo(10));
    const kpi = computeCompletionRateKpi([submitted(1, 70)], range);
    expect(kpi.previous).toBeNull();
    expect(kpi.delta).toBeNull();
    const none = computeCompletionRateKpi([], range);
    expect(none.value).toBeNull();
  });
});

describe("computeAverageScoreKpi", () => {
  it("média e desvio do período, com delta vs. janela anterior", () => {
    const range = resolvePeriodRange("30d", NOW, null);
    const rows = [submitted(3, 80), submitted(2, 90), submitted(40, 70), submitted(45, 70), submitted(1, null)];
    const kpi = computeAverageScoreKpi(rows, range);
    expect(kpi.value).toBe(85);
    expect(kpi.previous).toBe(70);
    expect(kpi.delta).toBe(15);
    expect(kpi.stdDev).toBe(7.1);
    expect(kpi.sampleSize).toBe(2);
  });

  it("sem dispersão com 1 nota; sem dados dá null", () => {
    const range = resolvePeriodRange("7d", NOW, null);
    expect(computeAverageScoreKpi([submitted(1, 60)], range).stdDev).toBeNull();
    const empty = computeAverageScoreKpi([], range);
    expect(empty.value).toBeNull();
    expect(empty.spark.every((point) => point.value === null)).toBe(true);
  });
});

describe("séries do gráfico", () => {
  const range = resolvePeriodRange("7d", NOW, null);

  it("atividade: concluídas por dia (inclui sem nota) e acumulado da janela", () => {
    const points = computeActivity([submitted(0.1, 80), submitted(0.2, null), submitted(3, 70), submitted(20, 70)], range);
    expect(points).toHaveLength(7);
    expect(points[points.length - 1].completed).toBe(2);
    expect(points[points.length - 1].cumulative).toBe(3);
  });

  it("por evento: só eventos ativos no período, maiores primeiro", () => {
    const events = [event({ id: "e1", name: "A", status: "completed" }), event({ id: "e2", name: "B", status: "in_progress" }), event({ id: "e3", name: "C", status: "completed" })];
    const rows = [
      submitted(1, 80, { eventId: "e1" }),
      row({ eventId: "e2" }),
      row({ eventId: "e2" }),
      submitted(60, 80, { eventId: "e3" }), // fora da janela e evento encerrado
    ];
    const bars = computeEventBars(rows, events, range);
    expect(bars.map((bar) => bar.eventId)).toEqual(["e2", "e1"]);
    expect(bars[0]).toMatchObject({ completed: 0, total: 2 });
  });

  it("notas: 10 faixas, 100% cai na última", () => {
    const buckets = computeScoreBuckets([submitted(1, 100), submitted(1, 95), submitted(1, 5), submitted(1, 50)], range);
    expect(buckets).toHaveLength(10);
    expect(buckets[9].count).toBe(2);
    expect(buckets[0].count).toBe(1);
    expect(buckets[5].count).toBe(1);
  });
});

describe("deriveOverviewInsights", () => {
  const base = { atRisk: 0, overdue: 0, assignmentsWithoutEvaluator: 0, rows: [] as OverviewEvaluationRow[], events: [event()], range: resolvePeriodRange("30d", NOW, null) };

  it("sem condição não há insights", () => {
    expect(deriveOverviewInsights(base)).toEqual([]);
  });

  it("ordena por gravidade e limita a 2", () => {
    const insights = deriveOverviewInsights({ ...base, atRisk: 4, overdue: 1, assignmentsWithoutEvaluator: 3 });
    expect(insights.map((i) => i.code)).toEqual(["overdue", "due_soon"]);
    expect(insights[1].message).toBe("4 avaliações vencem em menos de 24h");
  });

  it("evento com nota ≥ 10 pontos abaixo da média vira insight (amostra mínima)", () => {
    const events = [event({ id: "e1", name: "Redes" }), event({ id: "e2", name: "Outro" })];
    const rows = [
      submitted(1, 60, { eventId: "e1" }),
      submitted(1, 60, { eventId: "e1" }),
      submitted(1, 60, { eventId: "e1" }),
      submitted(1, 90, { eventId: "e2" }),
      submitted(1, 90, { eventId: "e2" }),
      submitted(1, 90, { eventId: "e2" }),
    ];
    const [insight] = deriveOverviewInsights({ ...base, rows, events });
    expect(insight.code).toBe("event_score_gap");
    expect(insight.severity).toBe("info");
    expect(insight.id).toMatch(/^event_score_gap:/);
    expect(insight.message).toMatch(/nota 1,5 (abaixo|acima) da média/);

    const fewScores = deriveOverviewInsights({ ...base, rows: rows.slice(0, 2), events });
    expect(fewScores).toEqual([]);
  });
});
