import { describe, expect, it } from "vitest";
import type { EvaluationStatus } from "@domains/evaluations/models/evaluation.model.types";
import { resolveEvaluationEditBlock, type EditAccessInput } from "./evaluationEditAccess.helper";

const NOW = new Date("2026-10-10T12:00:00.000Z");
const window = (startOffsetMin: number, endOffsetMin: number) => ({
  startsAt: new Date(NOW.getTime() + startOffsetMin * 60_000),
  endsAt: new Date(NOW.getTime() + endOffsetMin * 60_000),
});

const input = (overrides: Partial<EditAccessInput> & { status?: EvaluationStatus } = {}): EditAccessInput => ({
  event: { status: "in_progress", isArchived: false, isMember: true },
  evaluation: { status: overrides.status ?? "in_progress", discarded: false, lockedAt: null },
  session: null,
  now: NOW,
  ...overrides,
});

describe("resolveEvaluationEditBlock — caminho livre", () => {
  it("evento em andamento, membro, avaliação aberta, sem bloqueio nem janela ⇒ null", () => {
    expect(resolveEvaluationEditBlock(input())).toBeNull();
  });

  it("avaliação de apresentação (sem evento) pula a guarda de evento e de membro", () => {
    expect(resolveEvaluationEditBlock(input({ event: null }))).toBeNull();
    expect(resolveEvaluationEditBlock(input({ event: null, evaluation: { status: "completed" } }))).toMatchObject({ code: "EVALUATION_NOT_EDITABLE" });
  });
});

describe("resolveEvaluationEditBlock — cada causa e seu código/HTTP", () => {
  it.each([
    ["completed", false, "EVENT_ALREADY_FINISHED"],
    ["cancelled", false, "EVENT_ALREADY_FINISHED"],
    ["upcoming", false, "EVENT_NOT_IN_PROGRESS"],
    ["in_progress", true, "EVENT_ARCHIVED"],
  ])("evento %s (arquivado=%s) ⇒ 409 %s com o status do evento", (status, isArchived, code) => {
    expect(resolveEvaluationEditBlock(input({ event: { status, isArchived, isMember: true } }))).toMatchObject({
      httpStatus: 409,
      code,
      details: { eventStatus: status },
    });
  });

  it("não é mais membro ⇒ 403 EVALUATOR_NOT_EVENT_MEMBER", () => {
    expect(resolveEvaluationEditBlock(input({ event: { status: "in_progress", isArchived: false, isMember: false } }))).toMatchObject({
      httpStatus: 403,
      code: "EVALUATOR_NOT_EVENT_MEMBER",
    });
  });

  it.each([
    ["completed", "EVALUATION_NOT_EDITABLE"],
    ["no_show", "EVALUATION_NOT_EDITABLE"],
    ["not_evaluated", "EVALUATION_NOT_EDITABLE"],
  ] as const)("avaliação %s ⇒ 409 %s com o status", (status, code) => {
    expect(resolveEvaluationEditBlock(input({ evaluation: { status } }))).toMatchObject({ httpStatus: 409, code, details: { status } });
  });

  it("descartada ⇒ 409 EVALUATION_DISCARDED", () => {
    expect(resolveEvaluationEditBlock(input({ evaluation: { status: "in_progress", discarded: true } }))).toMatchObject({
      httpStatus: 409,
      code: "EVALUATION_DISCARDED",
    });
  });

  it("bloqueio manual ⇒ 409 EVALUATION_LOCKED (agora com código, para o front distinguir)", () => {
    expect(resolveEvaluationEditBlock(input({ evaluation: { status: "in_progress", lockedAt: NOW } }))).toMatchObject({
      httpStatus: 409,
      code: "EVALUATION_LOCKED",
    });
  });
});

describe("resolveEvaluationEditBlock — ordem das causas (a mais útil primeiro)", () => {
  const everything = (): EditAccessInput => ({
    event: { status: "completed", isArchived: true, isMember: false },
    evaluation: { status: "completed", discarded: true, lockedAt: NOW },
    session: { restricted: true, window: window(60, 120) },
    now: NOW,
  });

  it("evento > membro > estado > bloqueio > janela", () => {
    const base = everything();
    expect(resolveEvaluationEditBlock(base)?.code).toBe("EVENT_ALREADY_FINISHED");

    const noEvent = { ...base, event: { status: "in_progress", isArchived: false, isMember: false } };
    expect(resolveEvaluationEditBlock(noEvent)?.code).toBe("EVALUATOR_NOT_EVENT_MEMBER");

    const memberOk = { ...noEvent, event: { status: "in_progress", isArchived: false, isMember: true } };
    expect(resolveEvaluationEditBlock(memberOk)?.code).toBe("EVALUATION_DISCARDED");

    const notDiscarded = { ...memberOk, evaluation: { status: "completed" as const, lockedAt: NOW } };
    expect(resolveEvaluationEditBlock(notDiscarded)?.code).toBe("EVALUATION_NOT_EDITABLE");

    const open = { ...notDiscarded, evaluation: { status: "available" as const, lockedAt: NOW } };
    expect(resolveEvaluationEditBlock(open)?.code).toBe("EVALUATION_LOCKED");

    const unlocked = { ...open, evaluation: { status: "available" as const, lockedAt: null } };
    expect(resolveEvaluationEditBlock(unlocked)?.code).toBe("EVALUATION_OUTSIDE_SESSION");
  });
});

describe("resolveEvaluationEditBlock — janela da sessão (só impede COMEÇAR ANTES de abrir)", () => {
  it.each(["scheduled", "available"] as const)("%s antes da sessão ⇒ 409 EVALUATION_OUTSIDE_SESSION (before_session) com a janela", (status) => {
    const w = window(30, 90);
    const block = resolveEvaluationEditBlock(input({ evaluation: { status }, session: { restricted: true, window: w } }));

    expect(block).toMatchObject({
      httpStatus: 409,
      code: "EVALUATION_OUTSIDE_SESSION",
      details: { reason: "before_session", sessionStartsAt: w.startsAt.toISOString(), sessionEndsAt: w.endsAt.toISOString() },
    });
    expect(block?.message).toContain("só abre quando a sessão começar");
  });

  it.each(["scheduled", "available"] as const)("%s depois da sessão (atrasada) ⇒ continua respondível", (status) => {
    expect(resolveEvaluationEditBlock(input({ evaluation: { status }, session: { restricted: true, window: window(-120, -30) } }))).toBeNull();
  });

  it("atrasada mas evento encerrado ⇒ segue bloqueada pela guarda de evento", () => {
    const block = resolveEvaluationEditBlock(
      input({ event: { status: "completed", isArchived: false, isMember: true }, evaluation: { status: "available" }, session: { restricted: true, window: window(-120, -30) } }),
    );
    expect(block?.code).toBe("EVENT_ALREADY_FINISHED");
  });

  it("quem JÁ iniciou (in_progress) termina depois que a sessão fecha", () => {
    expect(resolveEvaluationEditBlock(input({ evaluation: { status: "in_progress" }, session: { restricted: true, window: window(-120, -30) } }))).toBeNull();
  });

  it("dentro da janela, sem restrição ou sem sessão ⇒ livre", () => {
    expect(resolveEvaluationEditBlock(input({ evaluation: { status: "available" }, session: { restricted: true, window: window(-10, 50) } }))).toBeNull();
    expect(resolveEvaluationEditBlock(input({ evaluation: { status: "available" }, session: { restricted: false, window: window(30, 90) } }))).toBeNull();
    expect(resolveEvaluationEditBlock(input({ evaluation: { status: "available" }, session: { restricted: true, window: null } }))).toBeNull();
    expect(resolveEvaluationEditBlock(input({ evaluation: { status: "available" }, session: null }))).toBeNull();
  });
});
