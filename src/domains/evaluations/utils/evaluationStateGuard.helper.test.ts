import { describe, expect, it } from "vitest";
import { EVALUATION_STATUSES, EVALUATION_TERMINAL_STATUSES } from "@domains/evaluations/models/evaluation.model.types";
import { getEvaluationEditBlock } from "./evaluationStateGuard.helper";

describe("getEvaluationEditBlock", () => {
  it.each(EVALUATION_TERMINAL_STATUSES)("status terminal %s → EVALUATION_NOT_EDITABLE com mensagem própria", (status) => {
    const block = getEvaluationEditBlock({ status });
    expect(block?.code).toBe("EVALUATION_NOT_EDITABLE");
    expect(block?.message.length).toBeGreaterThan(10);
  });

  it("cada status terminal tem uma mensagem diferente (o avaliador precisa saber o motivo)", () => {
    const messages = EVALUATION_TERMINAL_STATUSES.map((status) => getEvaluationEditBlock({ status })?.message);
    expect(new Set(messages).size).toBe(EVALUATION_TERMINAL_STATUSES.length);
  });

  it.each(EVALUATION_STATUSES.filter((s) => !EVALUATION_TERMINAL_STATUSES.includes(s)))(
    "status %s (não terminal, não descartada) → pode editar",
    (status) => {
      expect(getEvaluationEditBlock({ status })).toBeNull();
      expect(getEvaluationEditBlock({ status, discarded: false })).toBeNull();
      expect(getEvaluationEditBlock({ status, discarded: null })).toBeNull();
    },
  );

  it("descartada bloqueia em qualquer status e vence a causa de status terminal", () => {
    expect(getEvaluationEditBlock({ status: "in_progress", discarded: true })?.code).toBe("EVALUATION_DISCARDED");
    expect(getEvaluationEditBlock({ status: "completed", discarded: true })?.code).toBe("EVALUATION_DISCARDED");
  });
});
