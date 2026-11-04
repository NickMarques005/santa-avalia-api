import { describe, expect, it } from "vitest";
import { getEvaluationDiscardEventBlock, getEvaluationEventBlock } from "./evaluationEventGuard.helper";

describe("getEvaluationDiscardEventBlock", () => {
  it.each(["in_progress", "completed"])("evento %s (não arquivado) aceita descartar/restaurar", (status) => {
    expect(getEvaluationDiscardEventBlock({ status, isArchived: false })).toBeNull();
    expect(getEvaluationDiscardEventBlock({ status })).toBeNull();
  });

  it("cancelado ⇒ EVENT_ALREADY_FINISHED; não iniciado ⇒ EVENT_NOT_IN_PROGRESS", () => {
    expect(getEvaluationDiscardEventBlock({ status: "cancelled" })?.code).toBe("EVENT_ALREADY_FINISHED");
    expect(getEvaluationDiscardEventBlock({ status: "upcoming" })?.code).toBe("EVENT_NOT_IN_PROGRESS");
    expect(getEvaluationDiscardEventBlock({ status: "draft" })?.code).toBe("EVENT_NOT_IN_PROGRESS");
  });

  it("arquivado bloqueia mesmo encerrado ou em andamento", () => {
    expect(getEvaluationDiscardEventBlock({ status: "completed", isArchived: true })?.code).toBe("EVENT_ARCHIVED");
    expect(getEvaluationDiscardEventBlock({ status: "in_progress", isArchived: true })?.code).toBe("EVENT_ARCHIVED");
  });

  it("encerrado com resultados PUBLICADOS ⇒ RESULTS_PUBLISHED (retire a publicação para revisar)", () => {
    const block = getEvaluationDiscardEventBlock({ status: "completed", resultsPublishedAt: new Date("2026-10-10T12:00:00Z") });
    expect(block?.code).toBe("RESULTS_PUBLISHED");
    expect(block?.message).toMatch(/retire a publicação/i);
  });

  it("publicação retirada (null/ausente) volta a aceitar o descarte; em andamento ignora o campo", () => {
    expect(getEvaluationDiscardEventBlock({ status: "completed", resultsPublishedAt: null })).toBeNull();
    expect(getEvaluationDiscardEventBlock({ status: "completed" })).toBeNull();
    expect(getEvaluationDiscardEventBlock({ status: "in_progress", resultsPublishedAt: "2026-10-10T12:00:00Z" })).toBeNull();
  });

  it("outros bloqueios têm precedência sobre o de publicação", () => {
    expect(getEvaluationDiscardEventBlock({ status: "completed", isArchived: true, resultsPublishedAt: new Date() })?.code).toBe("EVENT_ARCHIVED");
  });

  it("encerrado NÃO vira editável para o autosave (só o descarte o aceita)", () => {
    expect(getEvaluationEventBlock({ status: "completed" })?.code).toBe("EVENT_ALREADY_FINISHED");
  });
});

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
