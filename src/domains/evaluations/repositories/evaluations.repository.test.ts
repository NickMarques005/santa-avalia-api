import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * "Respostas" por formulário na gestão = avaliações CONCLUÍDAS e não descartadas. Mongo SUBSTITUÍDO: provam o
 * pipeline (só `completed`, sem descartadas, agrupado por form), a conversão pra Map e o curto-circuito sem ids.
 */

const OID = (n: number) => n.toString(16).padStart(24, "0");

const mocks = vi.hoisted(() => ({ aggregate: vi.fn() }));

vi.mock("../models/evaluation.model", () => ({ EvaluationModel: { aggregate: mocks.aggregate } }));

import { aggregateResponsesSummaryByForms, countCompletedEvaluationsByForms } from "./evaluations.repository";

describe("countCompletedEvaluationsByForms", () => {
  beforeEach(() => vi.clearAllMocks());

  it("sem forms: devolve Map vazio e nem consulta o banco", async () => {
    const result = await countCompletedEvaluationsByForms([]);

    expect(result.size).toBe(0);
    expect(mocks.aggregate).not.toHaveBeenCalled();
  });

  it("filtra concluídas não descartadas dos forms pedidos e agrupa por form", async () => {
    mocks.aggregate.mockResolvedValue([
      { _id: OID(1), count: 12 },
      { _id: OID(2), count: 3 },
    ]);

    const result = await countCompletedEvaluationsByForms([OID(1), OID(2), OID(3)]);

    const [pipeline] = mocks.aggregate.mock.calls[0];
    expect(pipeline[0].$match.status).toBe("completed");
    expect(pipeline[0].$match.discarded).toEqual({ $ne: true });
    expect(pipeline[0].$match.formId.$in.map(String)).toEqual([OID(1), OID(2), OID(3)]);
    expect(pipeline[1]).toEqual({ $group: { _id: "$formId", count: { $sum: 1 } } });

    expect(result.get(OID(1))).toBe(12);
    expect(result.get(OID(2))).toBe(3);
    // form sem nenhuma concluída não aparece — quem consome assume 0
    expect(result.has(OID(3))).toBe(false);
  });
});

describe("aggregateResponsesSummaryByForms", () => {
  const previousStart = new Date("2026-09-09T12:00:00Z");
  const currentStart = new Date("2026-09-23T12:00:00Z");

  beforeEach(() => vi.clearAllMocks());

  it("sem forms: resumo zerado e nem consulta o banco", async () => {
    const result = await aggregateResponsesSummaryByForms([], currentStart, previousStart, "America/Sao_Paulo");

    expect(result.totals).toEqual({ completed: 0, eligible: 0 });
    expect(result.daily).toEqual([]);
    expect(mocks.aggregate).not.toHaveBeenCalled();
  });

  it("exclui descartadas e agendadas e converte o $facet no resumo", async () => {
    mocks.aggregate.mockResolvedValue([
      {
        totals: [{ _id: null, completed: 8, eligible: 10 }],
        windows: [{ _id: "current", completed: 5, eligible: 6 }],
        daily: [{ _id: "2026-10-06", count: 2 }],
        completedFormIds: [{ _id: OID(1) }],
      },
    ]);

    const result = await aggregateResponsesSummaryByForms([OID(1)], currentStart, previousStart, "America/Sao_Paulo");

    const [pipeline] = mocks.aggregate.mock.calls[0];
    expect(pipeline[0].$match).toMatchObject({ discarded: { $ne: true }, status: { $ne: "scheduled" } });
    expect(result).toEqual({
      totals: { completed: 8, eligible: 10 },
      current: { completed: 5, eligible: 6 },
      previous: { completed: 0, eligible: 0 }, // janela sem avaliações não aparece no $group
      daily: [{ day: "2026-10-06", count: 2 }],
      completedFormIds: [OID(1)],
    });
  });
});
