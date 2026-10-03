import { describe, expect, it } from "vitest";
import { toEvaluatorView } from "./evaluationVisibility.helper";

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
