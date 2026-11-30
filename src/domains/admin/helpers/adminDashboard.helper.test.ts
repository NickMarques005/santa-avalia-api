import { describe, expect, it } from "vitest";
import {
  type AttentionInput,
  classifyEventAttention,
  compareAttention,
  countPendingProjects,
  resolveDashboardRange,
} from "./adminDashboard.helper";

const NOW = new Date("2026-11-10T15:40:00.000Z");
const H = 3_600_000;
const D = 24 * H;

describe("resolveDashboardRange", () => {
  it("alinha cada período ao início do bucket em UTC", () => {
    expect(resolveDashboardRange("last24h", NOW)).toMatchObject({
      from: new Date("2026-11-09T16:00:00.000Z"),
      unit: "hour",
    });
    expect(resolveDashboardRange("last7days", NOW)).toMatchObject({
      from: new Date("2026-11-04T00:00:00.000Z"),
      unit: "day",
    });
    expect(resolveDashboardRange("last30days", NOW).from).toEqual(
      new Date("2026-10-12T00:00:00.000Z"),
    );
    expect(resolveDashboardRange("semester", NOW)).toMatchObject({
      from: new Date("2026-06-01T00:00:00.000Z"),
      unit: "month",
    });
    expect(resolveDashboardRange("year", NOW).from).toEqual(
      new Date("2026-01-01T00:00:00.000Z"),
    );
  });
});

const base: AttentionInput = {
  status: "in_progress",
  isPublished: true,
  startAt: new Date(NOW.getTime() - 5 * D),
  endAt: new Date(NOW.getTime() + 5 * D),
  closedAt: null,
  resultsPublishedAt: null,
  progress: { completed: 5, total: 10 },
  overdueCount: 0,
};

describe("classifyEventAttention", () => {
  it("evento saudável não entra", () => {
    expect(classifyEventAttention(base, NOW)).toBeNull();
  });

  it("upcoming publicado com início passado (além da folga) = late_start", () => {
    const input = {
      ...base,
      status: "upcoming",
      startAt: new Date(NOW.getTime() - H),
    };
    expect(classifyEventAttention(input, NOW)).toBe("late_start");
    expect(
      classifyEventAttention(
        { ...input, startAt: new Date(NOW.getTime() - 5 * 60_000) },
        NOW,
      ),
    ).toBeNull();
    expect(
      classifyEventAttention({ ...input, isPublished: false }, NOW),
    ).toBeNull();
  });

  it("menos de 48h para o fim e não terminou = ending_soon (vence low_progress)", () => {
    const input = {
      ...base,
      endAt: new Date(NOW.getTime() + 10 * H),
      progress: { completed: 1, total: 10 },
    };
    expect(classifyEventAttention(input, NOW)).toBe("ending_soon");
    expect(
      classifyEventAttention(
        { ...input, progress: { completed: 10, total: 10 } },
        NOW,
      ),
    ).toBeNull();
  });

  it("mais de 25 pontos abaixo do esperado pelo tempo = low_progress", () => {
    // 50% do tempo passou; 20% feito → 30pp abaixo.
    expect(
      classifyEventAttention(
        { ...base, progress: { completed: 2, total: 10 } },
        NOW,
      ),
    ).toBe("low_progress");
    // 30% feito → 20pp abaixo: ok.
    expect(
      classifyEventAttention(
        { ...base, progress: { completed: 3, total: 10 } },
        NOW,
      ),
    ).toBeNull();
  });

  it("avaliações atrasadas = overdue_evaluations", () => {
    expect(classifyEventAttention({ ...base, overdueCount: 2 }, NOW)).toBe(
      "overdue_evaluations",
    );
  });

  it("encerrado há mais de 7 dias sem divulgar = results_pending", () => {
    const closed = {
      ...base,
      status: "closed",
      closedAt: new Date(NOW.getTime() - 8 * D),
    };
    expect(classifyEventAttention(closed, NOW)).toBe("results_pending");
    expect(
      classifyEventAttention(
        { ...closed, closedAt: new Date(NOW.getTime() - 6 * D) },
        NOW,
      ),
    ).toBeNull();
    expect(
      classifyEventAttention({ ...closed, resultsPublishedAt: NOW }, NOW),
    ).toBeNull();
    // Sem data real de encerramento, usa o fim previsto.
    expect(
      classifyEventAttention(
        { ...closed, closedAt: null, endAt: new Date(NOW.getTime() - 9 * D) },
        NOW,
      ),
    ).toBe("results_pending");
  });
});

describe("compareAttention", () => {
  it("ordena por urgência e desempata pelo fim mais próximo", () => {
    const list = [
      { alertType: "results_pending" as const, endAt: null },
      {
        alertType: "low_progress" as const,
        endAt: new Date(NOW.getTime() + 3 * D),
      },
      {
        alertType: "low_progress" as const,
        endAt: new Date(NOW.getTime() + D),
      },
      { alertType: "late_start" as const, endAt: null },
    ];
    expect(
      list
        .sort(compareAttention)
        .map((e) => [e.alertType, e.endAt?.getTime() ?? null]),
    ).toEqual([
      ["late_start", null],
      ["low_progress", NOW.getTime() + D],
      ["low_progress", NOW.getTime() + 3 * D],
      ["results_pending", null],
    ]);
  });
});

describe("countPendingProjects", () => {
  it("pendente = tem avaliações e nenhuma iniciada", () => {
    expect(
      countPendingProjects([
        { projectId: "a", status: "scheduled", count: 2 },
        { projectId: "a", status: "available", count: 1 },
        { projectId: "b", status: "scheduled", count: 1 },
        { projectId: "b", status: "in_progress", count: 1 },
        { projectId: "c", status: "completed", count: 3 },
        { projectId: "d", status: "scheduled", count: 0 },
      ]),
    ).toEqual({ evaluated: 2, pending: 1 });
  });
});
