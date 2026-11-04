import { describe, expect, it } from "vitest";
import { getEventSessionStatus } from "@domains/eventSessions/helpers/sessionStatus.helper";
import {
  deriveEvaluationStatus,
  evaluateAvailability,
  isLateStart,
  isNotStartedStatus,
  type SessionWindow,
} from "./evaluationAvailability.helper";

const NOW = new Date("2026-10-10T12:00:00.000Z");
const at = (offsetMs: number) => new Date(NOW.getTime() + offsetMs);
const MIN = 60_000;
const window = (startOffset: number, endOffset: number): SessionWindow => ({
  startsAt: at(startOffset),
  endsAt: at(endOffset),
});

describe("getEventSessionStatus", () => {
  it("antes do início é upcoming, dentro é ongoing, depois é ended", () => {
    expect(getEventSessionStatus(at(10 * MIN), at(70 * MIN), NOW)).toBe("upcoming");
    expect(getEventSessionStatus(at(-10 * MIN), at(50 * MIN), NOW)).toBe("ongoing");
    expect(getEventSessionStatus(at(-70 * MIN), at(-10 * MIN), NOW)).toBe("ended");
  });
  it("as fronteiras são inclusivas (mesmas do filtro da listagem)", () => {
    expect(getEventSessionStatus(NOW, at(MIN), NOW)).toBe("ongoing");
    expect(getEventSessionStatus(at(-MIN), NOW, NOW)).toBe("ongoing");
  });
  it("aceita ISO string e timestamp", () => {
    expect(getEventSessionStatus(at(-MIN).toISOString(), at(MIN).getTime(), NOW)).toBe("ongoing");
  });
});

describe("evaluateAvailability", () => {
  it("sem restrição de sessão está sempre aberta", () => {
    expect(evaluateAvailability(false, null, NOW)).toEqual({ open: true, reason: null });
    expect(evaluateAvailability(false, window(60 * MIN, 120 * MIN), NOW)).toEqual({ open: true, reason: null });
  });
  it("restrita: aberta só dentro da janela (fronteiras inclusivas)", () => {
    expect(evaluateAvailability(true, window(-10 * MIN, 10 * MIN), NOW)).toEqual({ open: true, reason: null });
    expect(evaluateAvailability(true, { startsAt: NOW, endsAt: at(MIN) }, NOW).open).toBe(true);
    expect(evaluateAvailability(true, { startsAt: at(-MIN), endsAt: NOW }, NOW).open).toBe(true);
  });
  it("restrita antes da sessão → before_session; depois → after_session", () => {
    expect(evaluateAvailability(true, window(10 * MIN, 70 * MIN), NOW)).toEqual({ open: false, reason: "before_session" });
    expect(evaluateAvailability(true, window(-70 * MIN, -10 * MIN), NOW)).toEqual({ open: false, reason: "after_session" });
  });
  it("restrita mas sem sessão vinculada: não há o que restringir (sessionMode \"free\" é o padrão)", () => {
    expect(evaluateAvailability(true, null, NOW)).toEqual({ open: true, reason: null });
    expect(evaluateAvailability(true, undefined, NOW)).toEqual({ open: true, reason: null });
  });
});

describe("deriveEvaluationStatus", () => {
  const open = { open: true, reason: null } as const;
  const closed = { open: false, reason: "before_session" } as const;

  it("scheduled vira available quando a janela abre, e available volta a scheduled fora dela", () => {
    expect(deriveEvaluationStatus("scheduled", open)).toBe("available");
    expect(deriveEvaluationStatus("available", closed)).toBe("scheduled");
    expect(deriveEvaluationStatus("scheduled", closed)).toBe("scheduled");
    expect(deriveEvaluationStatus("available", open)).toBe("available");
  });
  it("janela já fechada (after_session) sem ter começado ⇒ overdue (atrasada), em scheduled e available", () => {
    const after = { open: false, reason: "after_session" } as const;
    expect(deriveEvaluationStatus("scheduled", after)).toBe("overdue");
    expect(deriveEvaluationStatus("available", after)).toBe("overdue");
  });
  it("status que já carregam fato (começou, terminou, ausente…) nunca são reescritos", () => {
    for (const status of ["in_progress", "completed", "not_evaluated", "no_show"] as const) {
      expect(deriveEvaluationStatus(status, closed)).toBe(status);
      expect(deriveEvaluationStatus(status, { open: false, reason: "after_session" })).toBe(status);
      expect(deriveEvaluationStatus(status, open)).toBe(status);
    }
  });
});

describe("isLateStart", () => {
  it("só é atraso quem NÃO começou, o vínculo é restrito e a sessão já terminou", () => {
    const ended = window(-70 * MIN, -10 * MIN);
    expect(isLateStart("available", true, ended, NOW)).toBe(true);
    expect(isLateStart("scheduled", true, ended, NOW)).toBe(true);
    expect(isLateStart("in_progress", true, ended, NOW)).toBe(false);
    expect(isLateStart("available", false, ended, NOW)).toBe(false);
    expect(isLateStart("available", true, null, NOW)).toBe(false);
    expect(isLateStart("available", true, window(-10 * MIN, 50 * MIN), NOW)).toBe(false);
    expect(isLateStart("available", true, window(10 * MIN, 70 * MIN), NOW)).toBe(false);
  });
});

describe("isNotStartedStatus", () => {
  it("só scheduled/available ainda não começaram", () => {
    expect(isNotStartedStatus("scheduled")).toBe(true);
    expect(isNotStartedStatus("available")).toBe(true);
    expect(isNotStartedStatus("in_progress")).toBe(false);
    expect(isNotStartedStatus("completed")).toBe(false);
  });
});
