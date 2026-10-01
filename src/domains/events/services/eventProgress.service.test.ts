import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  emits: [] as { room: string; event: string; data: any }[],
  dashboardCalls: 0,
  fail: false,
}));

vi.mock("@resources/socket", () => ({ getSocketIO: () => ({ io: true }) }));
vi.mock("@resources/socket/utils/emit", () => ({
  emitToRoom: vi.fn((_io: unknown, room: string, event: string, data: any) => {
    state.emits.push({ room, event, data });
  }),
}));
vi.mock("./eventLiveDashboard.service", () => ({
  loadLiveDashboard: vi.fn(async () => {
    state.dashboardCalls += 1;
    if (state.fail) throw new Error("mongo caiu");
    return {
      totalScheduledEvaluations: 4,
      completedCount: 1,
      pendingCount: 1,
      inProgressCount: 2,
      notEvaluatedCount: 0,
      noShowCount: 0,
      evaluatedProjectCount: 0,
      evaluatorCount: 2,
    };
  }),
}));
vi.mock("./eventLifecycleNotifications.service", () => ({
  summarizePendingEvaluations: vi.fn(async () => ({
    total: 3,
    byStatus: { scheduled: 0, available: 1, in_progress: 2, paused: 0 },
    evaluators: 2,
    perEvaluator: [
      { evaluatorId: "u-secreto-1", pending: 2 },
      { evaluatorId: "u-secreto-2", pending: 1 },
    ],
  })),
}));

import { PROGRESS_THROTTLE_MS, buildEventProgressPayload, cancelPendingEventProgress, scheduleEventProgress } from "./eventProgress.service";

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-10-10T12:00:00.000Z"));
  state.emits = [];
  state.dashboardCalls = 0;
  state.fail = false;
});
afterEach(() => {
  cancelPendingEventProgress();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("buildEventProgressPayload", () => {
  it("leva o painel e só os AGREGADOS das pendências — quem tem pendência não sai na room", async () => {
    const payload = await buildEventProgressPayload("ev1");

    expect(payload).toEqual({
      eventId: "ev1",
      dashboard: expect.objectContaining({ totalScheduledEvaluations: 4, inProgressCount: 2 }),
      pendingEvaluations: { total: 3, byStatus: { scheduled: 0, available: 1, in_progress: 2, paused: 0 }, evaluators: 2 },
      at: "2026-10-10T12:00:00.000Z",
    });
    expect(JSON.stringify(payload)).not.toContain("u-secreto");
    expect(JSON.stringify(payload)).not.toContain("perEvaluator");
  });
});

describe("scheduleEventProgress", () => {
  it("emite `event:progress` na room do evento, na hora na primeira vez", async () => {
    scheduleEventProgress("ev1");
    await vi.advanceTimersByTimeAsync(0);

    expect(state.emits).toHaveLength(1);
    expect(state.emits[0]).toMatchObject({ room: "event:ev1", event: "event:progress", data: { eventId: "ev1" } });
  });

  it("um autosave a cada 100 ms por 10 s gera poucas emissões, não 100", async () => {
    for (let i = 0; i < 100; i += 1) {
      scheduleEventProgress("ev1");
      await vi.advanceTimersByTimeAsync(100);
    }
    await vi.advanceTimersByTimeAsync(PROGRESS_THROTTLE_MS);

    expect(state.emits.length).toBeLessThanOrEqual(7);
    expect(state.emits.length).toBeGreaterThanOrEqual(5);
    expect(state.dashboardCalls).toBe(state.emits.length);
  });

  it("falha ao calcular (Mongo fora) não lança e não emite — o cliente refaz o fetch", async () => {
    state.fail = true;
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);

    expect(() => scheduleEventProgress("ev-falha")).not.toThrow();
    await vi.advanceTimersByTimeAsync(0);

    expect(state.emits).toEqual([]);
    expect(spy).toHaveBeenCalled();
  });
});
