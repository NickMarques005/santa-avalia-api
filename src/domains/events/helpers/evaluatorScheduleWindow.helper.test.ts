import { describe, expect, it } from "vitest";
import {
  ScheduleCheckAssignment,
  ScheduleCheckSession,
  findEvaluatorScheduleViolations,
  formatScheduleDay,
  formatScheduleMoment,
} from "./evaluatorScheduleWindow.helper";

// Fuso padrão do evento é America/Sao_Paulo (UTC-3, sem horário de verão desde 2019).
const brt = (iso: string) => new Date(`${iso}-03:00`);

const session = (overrides: Partial<ScheduleCheckSession> = {}): ScheduleCheckSession => ({
  startsAt: brt("2026-10-12T09:00:00"),
  endsAt: brt("2026-10-12T12:00:00"),
  ...overrides,
});

const assignment = (
  scheduledAt: Date | string | null,
  overrides: Partial<ScheduleCheckAssignment> = {},
): ScheduleCheckAssignment => ({
  id: "fa1",
  projectId: "p1",
  evaluators: [{ userId: "u1", name: "Ana", scheduledAt }],
  ...overrides,
});

const period = { startDate: "2026-10-12", endDate: "2026-10-14" };

describe("findEvaluatorScheduleViolations — vínculo com sessão", () => {
  const sessions = new Map([["fa1", session()]]);

  it("aceita horário dentro da janela da sessão (inclusive nas bordas)", () => {
    for (const at of ["2026-10-12T09:00:00", "2026-10-12T10:30:00", "2026-10-12T12:00:00"]) {
      expect(
        findEvaluatorScheduleViolations({ assignments: [assignment(brt(at))], sessionByAssignmentId: sessions, period }),
      ).toEqual([]);
    }
  });

  it("reprova horário antes ou depois da sessão, mesmo dentro do período do evento", () => {
    const before = findEvaluatorScheduleViolations({
      assignments: [assignment(brt("2026-10-12T08:59:00"))],
      sessionByAssignmentId: sessions,
      period,
    });
    const after = findEvaluatorScheduleViolations({
      assignments: [assignment(brt("2026-10-13T10:00:00"))],
      sessionByAssignmentId: sessions,
      period,
    });
    expect(before).toHaveLength(1);
    expect(before[0]).toMatchObject({ kind: "session", userId: "u1", formAssignmentId: "fa1", projectId: "p1" });
    expect(before[0].session).toEqual({ startsAt: session().startsAt, endsAt: session().endsAt });
    expect(after).toHaveLength(1);
    expect(after[0].kind).toBe("session");
  });

  it("aceita scheduledAt vindo como string ISO", () => {
    const result = findEvaluatorScheduleViolations({
      assignments: [assignment("2026-10-12T20:00:00.000Z")], // 17:00 em Brasília
      sessionByAssignmentId: sessions,
      period,
    });
    expect(result).toHaveLength(1);
  });

  it("avaliador sem horário marcado nunca é violação", () => {
    expect(
      findEvaluatorScheduleViolations({ assignments: [assignment(null)], sessionByAssignmentId: sessions, period }),
    ).toEqual([]);
  });

  it("ignora vínculo designado a sessão desatualizada (já é bloqueado à parte)", () => {
    const orphaned = new Map([["fa1", session({ orphaned: true })]]);
    expect(
      findEvaluatorScheduleViolations({
        assignments: [assignment(brt("2026-10-20T10:00:00"))],
        sessionByAssignmentId: orphaned,
        period,
      }),
    ).toEqual([]);
  });

  it("aponta só os avaliadores fora da janela, não o vínculo inteiro", () => {
    const result = findEvaluatorScheduleViolations({
      assignments: [
        {
          id: "fa1",
          projectId: "p1",
          evaluators: [
            { userId: "u1", name: "Ana", scheduledAt: brt("2026-10-12T10:00:00") },
            { userId: "u2", name: "Bruno", scheduledAt: brt("2026-10-12T15:00:00") },
          ],
        },
      ],
      sessionByAssignmentId: sessions,
      period,
    });
    expect(result.map((v) => v.userId)).toEqual(["u2"]);
  });
});

describe("findEvaluatorScheduleViolations — período do evento", () => {
  it("sem sessão designada, valida a data contra o período", () => {
    const empty = new Map<string, ScheduleCheckSession>();
    const inside = findEvaluatorScheduleViolations({
      assignments: [assignment(brt("2026-10-14T23:30:00"))],
      sessionByAssignmentId: empty,
      period,
    });
    const outside = findEvaluatorScheduleViolations({
      assignments: [assignment(brt("2026-10-15T00:30:00"))],
      sessionByAssignmentId: empty,
      period,
    });
    expect(inside).toEqual([]);
    expect(outside).toHaveLength(1);
    expect(outside[0]).toMatchObject({ kind: "period", session: null });
  });

  it("usa a data no fuso do evento, não a data UTC", () => {
    // 22:00 em Brasília do último dia = 01:00Z do dia seguinte — ainda é o último dia do evento.
    const result = findEvaluatorScheduleViolations({
      assignments: [assignment(brt("2026-10-14T22:00:00"))],
      sessionByAssignmentId: new Map(),
      period,
    });
    expect(result).toEqual([]);
  });

  it("evento de um dia só (sem endDate): o último dia é o startDate", () => {
    const oneDay = { startDate: "2026-10-12" };
    expect(
      findEvaluatorScheduleViolations({
        assignments: [assignment(brt("2026-10-12T18:00:00"))],
        sessionByAssignmentId: new Map(),
        period: oneDay,
      }),
    ).toEqual([]);
    expect(
      findEvaluatorScheduleViolations({
        assignments: [assignment(brt("2026-10-13T09:00:00"))],
        sessionByAssignmentId: new Map(),
        period: oneDay,
      }),
    ).toHaveLength(1);
  });

  it("restrictedToSessionPeriod=false: a sessão é só informativa, vale o período do evento", () => {
    const sessions = new Map([["fa1", session()]]);
    const free = assignment(brt("2026-10-13T20:00:00"), { restrictedToSessionPeriod: false });
    // fora da janela da sessão, mas dentro do período do evento
    expect(findEvaluatorScheduleViolations({ assignments: [free], sessionByAssignmentId: sessions, period })).toEqual([]);

    const outsidePeriod = assignment(brt("2026-10-20T10:00:00"), { restrictedToSessionPeriod: false });
    const result = findEvaluatorScheduleViolations({ assignments: [outsidePeriod], sessionByAssignmentId: sessions, period });
    expect(result).toHaveLength(1);
    expect(result[0].kind).toBe("period");
  });

  it("restrictedToSessionPeriod=false com sessão desatualizada ainda valida o período", () => {
    const orphaned = new Map([["fa1", session({ orphaned: true })]]);
    const result = findEvaluatorScheduleViolations({
      assignments: [assignment(brt("2026-10-20T10:00:00"), { restrictedToSessionPeriod: false })],
      sessionByAssignmentId: orphaned,
      period,
    });
    expect(result).toHaveLength(1);
  });

  it("período ausente/sem startDate não gera violação (period_missing já bloqueia)", () => {
    for (const p of [null, undefined, {}]) {
      expect(
        findEvaluatorScheduleViolations({
          assignments: [assignment(brt("2026-10-20T10:00:00"))],
          sessionByAssignmentId: new Map(),
          period: p,
        }),
      ).toEqual([]);
    }
  });
});

describe("formatação", () => {
  it("formata no fuso do evento", () => {
    expect(formatScheduleMoment(brt("2026-10-12T14:05:00"))).toBe("12/10 às 14:05");
    expect(formatScheduleDay("2026-10-09")).toBe("09/10");
  });
});
