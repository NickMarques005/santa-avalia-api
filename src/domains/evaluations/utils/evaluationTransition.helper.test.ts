import { describe, expect, it } from "vitest";
import { EVALUATION_STATUSES, EVALUATION_TERMINAL_STATUSES, type EvaluationStatus } from "@domains/evaluations/models/evaluation.model.types";
import { decideDiscard, decideLock, decideNoShow, decideRestore, decideUnlock } from "./evaluationTransition.helper";

describe("decideDiscard / decideRestore", () => {
  it("só a avaliação ENVIADA (completed) pode ser descartada", () => {
    expect(decideDiscard({ status: "completed" })).toEqual({ ok: true });
    expect(decideDiscard({ status: "completed", discarded: false })).toEqual({ ok: true });
  });

  it.each(EVALUATION_STATUSES.filter((s) => s !== "completed"))("%s ⇒ EVALUATION_NOT_DISCARDABLE", (status) => {
    expect(decideDiscard({ status })).toMatchObject({ ok: false, code: "EVALUATION_NOT_DISCARDABLE" });
  });

  it("já descartada ⇒ EVALUATION_ALREADY_DISCARDED (vence 'não descartável')", () => {
    expect(decideDiscard({ status: "completed", discarded: true })).toMatchObject({ ok: false, code: "EVALUATION_ALREADY_DISCARDED" });
    expect(decideDiscard({ status: "in_progress", discarded: true })).toMatchObject({ code: "EVALUATION_ALREADY_DISCARDED" });
  });

  it("restaurar só vale para descartada", () => {
    expect(decideRestore({ status: "completed", discarded: true })).toEqual({ ok: true });
    expect(decideRestore({ status: "completed" })).toMatchObject({ ok: false, code: "EVALUATION_NOT_DISCARDED" });
    expect(decideRestore({ status: "completed", discarded: false })).toMatchObject({ ok: false, code: "EVALUATION_NOT_DISCARDED" });
  });
});

const OPEN: EvaluationStatus[] = EVALUATION_STATUSES.filter((s) => !EVALUATION_TERMINAL_STATUSES.includes(s));
const LOCKED = new Date("2026-10-10T12:00:00Z");

describe("decideLock", () => {
  it.each(OPEN)("avaliação %s e livre ⇒ pode bloquear", (status) => {
    expect(decideLock({ status })).toEqual({ ok: true });
    expect(decideLock({ status, lockedAt: null })).toEqual({ ok: true });
  });

  it.each(EVALUATION_TERMINAL_STATUSES)("terminal %s ⇒ EVALUATION_ALREADY_TERMINAL", (status) => {
    expect(decideLock({ status })).toMatchObject({ ok: false, code: "EVALUATION_ALREADY_TERMINAL" });
  });

  it("já bloqueada ⇒ EVALUATION_ALREADY_LOCKED (aceita Date ou ISO)", () => {
    expect(decideLock({ status: "in_progress", lockedAt: LOCKED })).toMatchObject({ ok: false, code: "EVALUATION_ALREADY_LOCKED" });
    expect(decideLock({ status: "in_progress", lockedAt: LOCKED.toISOString() })).toMatchObject({ ok: false, code: "EVALUATION_ALREADY_LOCKED" });
  });

  it("terminal vence 'já bloqueada' (causa mais informativa)", () => {
    expect(decideLock({ status: "completed", lockedAt: LOCKED })).toMatchObject({ code: "EVALUATION_ALREADY_TERMINAL" });
  });
});

describe("decideNoShow", () => {
  it.each(OPEN)("%s ⇒ pode marcar ausência, bloqueada ou não", (status) => {
    expect(decideNoShow({ status })).toEqual({ ok: true });
    expect(decideNoShow({ status, lockedAt: LOCKED })).toEqual({ ok: true });
  });

  it.each(EVALUATION_TERMINAL_STATUSES)("terminal %s ⇒ EVALUATION_ALREADY_TERMINAL", (status) => {
    expect(decideNoShow({ status })).toMatchObject({ ok: false, code: "EVALUATION_ALREADY_TERMINAL" });
  });
});

describe("decideUnlock", () => {
  it("completed reabre em in_progress; no_show volta a available", () => {
    expect(decideUnlock({ status: "completed" })).toEqual({ ok: true, reopenTo: "in_progress" });
    expect(decideUnlock({ status: "no_show" })).toEqual({ ok: true, reopenTo: "available" });
  });

  it("encerrada E bloqueada: o mesmo unlock reabre (reopenTo não é null)", () => {
    expect(decideUnlock({ status: "completed", lockedAt: LOCKED })).toEqual({ ok: true, reopenTo: "in_progress" });
  });

  it.each(OPEN)("%s bloqueada ⇒ só remove o bloqueio (reopenTo null)", (status) => {
    expect(decideUnlock({ status, lockedAt: LOCKED })).toEqual({ ok: true, reopenTo: null });
  });

  it.each(OPEN)("%s sem bloqueio ⇒ EVALUATION_NOT_LOCKED (nada a desfazer)", (status) => {
    expect(decideUnlock({ status })).toMatchObject({ ok: false, code: "EVALUATION_NOT_LOCKED" });
  });

  it("not_evaluated nunca reabre (é o fechamento do evento), nem bloqueada", () => {
    expect(decideUnlock({ status: "not_evaluated" })).toMatchObject({ ok: false, code: "EVALUATION_NOT_REOPENABLE" });
    expect(decideUnlock({ status: "not_evaluated", lockedAt: LOCKED })).toMatchObject({ ok: false, code: "EVALUATION_NOT_REOPENABLE" });
  });

  it("descartada nunca reabre/desbloqueia — restaurar vem antes, em qualquer status", () => {
    for (const status of EVALUATION_STATUSES) {
      expect(decideUnlock({ status, lockedAt: LOCKED, discarded: true })).toMatchObject({ ok: false, code: "EVALUATION_DISCARDED" });
    }
  });
});
