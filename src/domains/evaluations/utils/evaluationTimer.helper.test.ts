import { describe, expect, it } from "vitest";
import { toEvaluationTimerView } from "./evaluationTimer.helper";

const now = new Date("2026-11-12T15:00:00Z");

describe("toEvaluationTimerView", () => {
  it("sem cronômetro: null", () => {
    expect(toEvaluationTimerView(null, now)).toBeNull();
  });

  it("rodando: acumulado + trecho desde runningSince", () => {
    const view = toEvaluationTimerView({ runningSince: new Date("2026-11-12T14:58:00Z"), accumulatedMs: 30_000, updatedByName: "Ana" }, now);
    expect(view).toMatchObject({ running: true, elapsedMs: 150_000, updatedBy: "Ana" });
  });

  it("pausado: só o acumulado", () => {
    expect(toEvaluationTimerView({ runningSince: null, accumulatedMs: 45_000 }, now)).toMatchObject({ running: false, elapsedMs: 45_000 });
  });

  it("relógio do servidor atrás de runningSince não gera tempo negativo", () => {
    expect(toEvaluationTimerView({ runningSince: new Date("2026-11-12T15:00:05Z"), accumulatedMs: 0 }, now)?.elapsedMs).toBe(0);
  });
});
