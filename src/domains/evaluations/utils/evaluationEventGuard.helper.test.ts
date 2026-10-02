import { describe, expect, it } from "vitest";
import { getEvaluationEventBlock } from "./evaluationEventGuard.helper";

describe("getEvaluationEventBlock", () => {
  it("evento em andamento e não arquivado → pode editar", () => {
    expect(getEvaluationEventBlock({ status: "in_progress", isArchived: false })).toBeNull();
    expect(getEvaluationEventBlock({ status: "in_progress" })).toBeNull();
    expect(getEvaluationEventBlock({ status: "in_progress", isArchived: null })).toBeNull();
  });

  it.each(["completed", "cancelled"])("evento %s → EVENT_ALREADY_FINISHED", (status) => {
    expect(getEvaluationEventBlock({ status })?.code).toBe("EVENT_ALREADY_FINISHED");
  });

  it("encerrado e cancelado têm mensagens distintas", () => {
    expect(getEvaluationEventBlock({ status: "completed" })?.message).not.toBe(getEvaluationEventBlock({ status: "cancelled" })?.message);
  });

  it.each(["draft", "upcoming", undefined, null, "qualquer-outro"])("evento com status %s → EVENT_NOT_IN_PROGRESS", (status) => {
    expect(getEvaluationEventBlock({ status })?.code).toBe("EVENT_NOT_IN_PROGRESS");
  });

  it("arquivado bloqueia mesmo em andamento; encerrado vem antes de arquivado", () => {
    expect(getEvaluationEventBlock({ status: "in_progress", isArchived: true })?.code).toBe("EVENT_ARCHIVED");
    expect(getEvaluationEventBlock({ status: "completed", isArchived: true })?.code).toBe("EVENT_ALREADY_FINISHED");
  });
});
