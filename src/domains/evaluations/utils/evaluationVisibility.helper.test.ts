import { describe, expect, it } from "vitest";
import { canEvaluatorViewResults, resolveProjectResultAccess, toEvaluatorProjectResult, toEvaluatorView } from "./evaluationVisibility.helper";

describe("toEvaluatorView", () => {
  const evaluation = {
    id: "eval-1",
    discarded: true,
    discardedAt: "2026-10-10T12:00:00.000Z",
    discardedById: "org-1",
    discardReason: "motivo interno",
    finalGrade: 7,
    answers: [{ questionId: "q1" }],
  };

  it("remove o motivo e o autor do descarte, e só eles", () => {
    const view = toEvaluatorView(evaluation);

    expect(view).not.toHaveProperty("discardReason");
    expect(view).not.toHaveProperty("discardedById");
    expect(view).toEqual({
      id: "eval-1",
      discarded: true,
      discardedAt: "2026-10-10T12:00:00.000Z",
      finalGrade: 7,
      answers: [{ questionId: "q1" }],
    });
  });

  it("não muta o original (a visão de gestão continua com o motivo)", () => {
    toEvaluatorView(evaluation);

    expect(evaluation.discardReason).toBe("motivo interno");
    expect(evaluation.discardedById).toBe("org-1");
  });

  it("avaliação sem descarte passa intacta", () => {
    expect(toEvaluatorView({ id: "e", status: "in_progress" })).toEqual({ id: "e", status: "in_progress" });
  });
});

describe("canEvaluatorViewResults", () => {
  const on = { evaluation: { resultsVisibleToEvaluators: true } };

  it("só com evento terminado, configuração ligada e quem avaliou o projeto", () => {
    expect(canEvaluatorViewResults({ status: "closed", settings: on }, true)).toBe(true);
    expect(canEvaluatorViewResults({ status: "completed", settings: on }, true)).toBe(true);
  });

  it("evento ainda em andamento: nada, mesmo ligado", () => {
    expect(canEvaluatorViewResults({ status: "in_progress", settings: on }, true)).toBe(false);
  });

  it("desligada ou ausente (evento antigo): nada", () => {
    expect(canEvaluatorViewResults({ status: "closed", settings: { evaluation: { resultsVisibleToEvaluators: false } } }, true)).toBe(false);
    expect(canEvaluatorViewResults({ status: "closed", settings: {} }, true)).toBe(false);
    expect(canEvaluatorViewResults({ status: "closed" }, true)).toBe(false);
  });

  it("quem não avaliou o projeto: nada", () => {
    expect(canEvaluatorViewResults({ status: "closed", settings: on }, false)).toBe(false);
  });
});

describe("resolveProjectResultAccess", () => {
  const on = { evaluation: { resultsVisibleToEvaluators: true } };

  it("devolve o motivo na ordem em que a pessoa consegue agir", () => {
    expect(resolveProjectResultAccess({ status: "closed" }, false)).toBe("not_released");
    expect(resolveProjectResultAccess({ status: "in_progress", settings: on }, false)).toBe("after_event_end");
    expect(resolveProjectResultAccess({ status: "closed", settings: on }, false)).toBe("needs_submission");
    expect(resolveProjectResultAccess({ status: "closed", settings: on }, true)).toBe("released");
  });
});

describe("toEvaluatorProjectResult", () => {
  const full = {
    projectId: "p1",
    projectName: "Robô",
    status: "final",
    method: "weightedMean",
    finalPercentage: 82.5,
    displayScore: 8.25,
    displayMaxScore: 10,
    evaluationsCount: 3,
    rank: 2,
    tied: false,
    rankedCount: 10,
    computedAt: "2026-10-10T12:00:00.000Z",
    revised: true,
    revision: 2,
    revisedAt: "2026-10-11T12:00:00.000Z",
    closingDisplayScore: 9,
    perFormScores: [
      {
        formAssignmentId: "fa1",
        formId: "f1",
        formTitle: "Critérios",
        round: 1,
        relativeWeight: 60,
        maxScore: 10,
        percentage: 82.5,
        score: 8.25,
        evaluationsCount: 3,
        discardedCount: 1,
        outlierEvaluationIds: ["e9"],
      },
    ],
  } as never;

  it("mantém nota, posição e nota por formulário", () => {
    const view = toEvaluatorProjectResult(full);

    expect(view).toMatchObject({ projectId: "p1", displayScore: 8.25, rank: 2, rankedCount: 10, status: "final" });
    expect(view.perFormScores).toEqual([
      { formAssignmentId: "fa1", formId: "f1", formTitle: "Critérios", round: 1, maxScore: 10, percentage: 82.5, score: 8.25, evaluationsCount: 3 },
    ]);
  });

  it("não deixa vazar revisão, pesos, descartes nem outliers", () => {
    const view = toEvaluatorProjectResult(full) as Record<string, unknown>;

    for (const key of ["revised", "revision", "revisedAt", "closingDisplayScore"]) expect(view).not.toHaveProperty(key);
    const [form] = view.perFormScores as Record<string, unknown>[];
    for (const key of ["relativeWeight", "discardedCount", "outlierEvaluationIds"]) expect(form).not.toHaveProperty(key);
  });
});
