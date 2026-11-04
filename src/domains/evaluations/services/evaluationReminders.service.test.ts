import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Varreduras #15 ("a sessão abriu") e #16 (lembrete de pendências) com repositório e envio SUBSTITUÍDOS: prova o que é
 * avisado, o agrupamento por avaliador, a reivindicação atômica (quem não vence não envia) e a devolução do claim
 * quando enfileirar falha — sem nunca lançar para o loop de manutenção.
 */

const NOW = new Date("2026-10-10T12:00:00.000Z");

const state = vi.hoisted(() => ({
  events: [] as { id: string; name: string; settings?: unknown }[],
  sessions: [] as { id: string; eventId: string; title: string | null }[],
  sessionAssignments: [] as { sessionId: string; formAssignmentId: string }[],
  restricted: new Set<string>(),
  waiting: [] as { evaluationId: string; evaluatorId: string; eventId: string; formAssignmentId: string }[],
  groups: [] as { eventId: string; evaluatorId: string; evaluationIds: string[] }[],
  claimResult: (ids: string[]) => ids.length,
  awaitingQueryIds: null as string[] | null,
  groupArgs: null as any,
  claimedPending: [] as any[],
  released: [] as { kind: string; ids: string[] }[],
  notifiedAvailable: [] as any[],
  notifiedPending: [] as any[],
  notifyFails: false,
  queries: [] as string[],
}));

vi.mock("../repositories/evaluationReminders.repository", () => ({
  findLiveEvents: vi.fn(async () => {
    state.queries.push("findLiveEvents");
    return state.events;
  }),
  findActiveSessions: vi.fn(async () => {
    state.queries.push("findActiveSessions");
    return state.sessions;
  }),
  findSessionAssignments: vi.fn(async () => state.sessionAssignments),
  findRestrictedAssignmentIds: vi.fn(async (ids: string[]) => new Set(ids.filter((id) => state.restricted.has(id)))),
  findScheduledAwaitingNotice: vi.fn(async (ids: string[]) => {
    state.awaitingQueryIds = ids;
    return state.waiting.filter((row) => ids.includes(row.formAssignmentId));
  }),
  claimAvailableNotice: vi.fn(async (ids: string[]) => state.claimResult(ids)),
  releaseAvailableNotice: vi.fn(async (ids: string[]) => {
    state.released.push({ kind: "available", ids });
  }),
  findPendingReminderGroups: vi.fn(async (eventIds: string[], cutoffs: unknown, limit: number) => {
    state.groupArgs = { eventIds, cutoffs, limit };
    return state.groups;
  }),
  claimPendingReminder: vi.fn(async (ids: string[], now: Date, remindedBefore: Date) => {
    state.claimedPending.push({ ids, now, remindedBefore });
    return state.claimResult(ids);
  }),
  releasePendingReminder: vi.fn(async (ids: string[]) => {
    state.released.push({ kind: "pending", ids });
  }),
}));
vi.mock("./evaluationNotifications.service", () => ({
  notifyEvaluationsAvailable: vi.fn(async (opts: unknown) => {
    if (state.notifyFails) throw new Error("redis fora");
    state.notifiedAvailable.push(opts);
  }),
  notifyPendingEvaluations: vi.fn(async (opts: unknown) => {
    if (state.notifyFails) throw new Error("redis fora");
    state.notifiedPending.push(opts);
  }),
}));

import { runEvaluationAvailableSweep, runEvaluationNotificationSweeps, runPendingReminderSweep } from "./evaluationReminders.service";

beforeEach(() => {
  state.events = [{ id: "e1", name: "Feira" }];
  state.sessions = [];
  state.sessionAssignments = [];
  state.restricted = new Set();
  state.waiting = [];
  state.groups = [];
  state.claimResult = (ids) => ids.length;
  state.awaitingQueryIds = null;
  state.groupArgs = null;
  state.claimedPending = [];
  state.released = [];
  state.notifiedAvailable = [];
  state.notifiedPending = [];
  state.notifyFails = false;
  state.queries = [];
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  vi.spyOn(console, "log").mockImplementation(() => undefined);
});

const arrangeOpenSession = () => {
  state.sessions = [
    { id: "s1", eventId: "e1", title: "Manhã" },
    { id: "s2", eventId: "e1", title: "Tarde" },
  ];
  state.sessionAssignments = [
    { sessionId: "s1", formAssignmentId: "fa1" },
    { sessionId: "s1", formAssignmentId: "fa2" },
    { sessionId: "s2", formAssignmentId: "fa3" },
    { sessionId: "s2", formAssignmentId: "fa-livre" },
  ];
  state.restricted = new Set(["fa1", "fa2", "fa3"]); // fa-livre NÃO é restrito à sessão
  state.waiting = [
    { evaluationId: "ev1", evaluatorId: "u1", eventId: "e1", formAssignmentId: "fa1" },
    { evaluationId: "ev2", evaluatorId: "u2", eventId: "e1", formAssignmentId: "fa2" },
    { evaluationId: "ev3", evaluatorId: "u1", eventId: "e1", formAssignmentId: "fa3" },
    { evaluationId: "ev4", evaluatorId: "u3", eventId: "e1", formAssignmentId: "fa-livre" },
  ];
};

describe("#15 — a sessão abriu", () => {
  it("avisa UMA vez por avaliador, somando as avaliações liberadas (inclusive de sessões diferentes) e listando as sessões", async () => {
    arrangeOpenSession();

    const report = await runEvaluationAvailableSweep(NOW);

    expect(report).toEqual({ candidates: 2, sent: 2 });
    expect(state.notifiedAvailable).toEqual([
      { event: { id: "e1", name: "Feira" }, evaluatorId: "u1", evaluationIds: ["ev1", "ev3"], sessionTitles: ["Manhã", "Tarde"] },
      { event: { id: "e1", name: "Feira" }, evaluatorId: "u2", evaluationIds: ["ev2"], sessionTitles: ["Manhã"] },
    ]);
  });

  it("só olha vínculos RESTRITOS à sessão (sem restrição a janela é só informativa e nada abre)", async () => {
    arrangeOpenSession();

    await runEvaluationAvailableSweep(NOW);

    expect(state.awaitingQueryIds?.sort()).toEqual(["fa1", "fa2", "fa3"]);
    expect(state.notifiedAvailable.flatMap((n) => n.evaluationIds)).not.toContain("ev4");
  });

  it("sem evento em andamento ou sem sessão acontecendo agora ⇒ nada a fazer (e nem consulta o resto)", async () => {
    state.events = [];
    expect(await runEvaluationAvailableSweep(NOW)).toEqual({ candidates: 0, sent: 0 });
    expect(state.queries).toEqual(["findLiveEvents"]);

    state.events = [{ id: "e1", name: "Feira" }];
    state.queries = [];
    expect(await runEvaluationAvailableSweep(NOW)).toEqual({ candidates: 0, sent: 0 });
    expect(state.queries).toEqual(["findLiveEvents", "findActiveSessions"]);
    expect(state.awaitingQueryIds).toBeNull();
  });

  it("outra instância já reivindicou (claim 0) ⇒ NÃO envia", async () => {
    arrangeOpenSession();
    state.claimResult = () => 0;

    const report = await runEvaluationAvailableSweep(NOW);

    expect(report.sent).toBe(0);
    expect(state.notifiedAvailable).toEqual([]);
    expect(state.released).toEqual([]); // não era nosso: nada a devolver
  });

  it("enfileirar falha ⇒ devolve o claim (para tentar de novo), não conta como enviado e NÃO lança", async () => {
    arrangeOpenSession();
    state.notifyFails = true;

    const report = await runEvaluationAvailableSweep(NOW);

    expect(report.sent).toBe(0);
    expect(state.released).toEqual([
      { kind: "available", ids: ["ev1", "ev3"] },
      { kind: "available", ids: ["ev2"] },
    ]);
  });

  it("um grupo que falha não impede os demais", async () => {
    arrangeOpenSession();
    let calls = 0;
    state.claimResult = (ids) => {
      calls += 1;
      if (calls === 1) throw new Error("mongo oscilou");
      return ids.length;
    };

    const report = await runEvaluationAvailableSweep(NOW);

    expect(report.sent).toBe(1);
    expect(state.notifiedAvailable.map((n) => n.evaluatorId)).toEqual(["u2"]);
  });
});

describe("#16 — lembrete de pendências", () => {
  const arrangeGroups = () => {
    state.groups = [
      { eventId: "e1", evaluatorId: "u1", evaluationIds: ["a", "b", "c"] },
      { eventId: "e1", evaluatorId: "u2", evaluationIds: ["d"] },
    ];
  };

  it("lembra cada avaliador com a contagem do que foi reivindicado e usa os cortes de 3 h / 24 h", async () => {
    arrangeGroups();

    const report = await runPendingReminderSweep(NOW);

    expect(report).toEqual({ candidates: 2, sent: 2 });
    expect(state.notifiedPending).toEqual([
      { event: { id: "e1", name: "Feira" }, evaluatorId: "u1", count: 3, now: NOW },
      { event: { id: "e1", name: "Feira" }, evaluatorId: "u2", count: 1, now: NOW },
    ]);
    expect(state.groupArgs.eventIds).toEqual(["e1"]);
    expect(state.groupArgs.cutoffs.createdBefore.toISOString()).toBe("2026-10-10T09:00:00.000Z");
    expect(state.groupArgs.cutoffs.remindedBefore.toISOString()).toBe("2026-10-09T12:00:00.000Z");
    expect(state.groupArgs.limit).toBe(200);
  });

  it("evento que desligou a cobrança (notifications.reminders.pendingEvaluations) fica fora da varredura", async () => {
    arrangeGroups();
    state.events = [{ id: "e1", name: "Feira", settings: { notifications: { reminders: { pendingEvaluations: false } } } }];

    expect(await runPendingReminderSweep(NOW)).toEqual({ candidates: 0, sent: 0 });
    expect(state.notifiedPending).toEqual([]);
  });

  it("o claim usa o corte de 24 h (só casa o que ainda está sem lembrete recente)", async () => {
    arrangeGroups();

    await runPendingReminderSweep(NOW);

    expect(state.claimedPending[0].now).toBe(NOW);
    expect(state.claimedPending[0].remindedBefore.toISOString()).toBe("2026-10-09T12:00:00.000Z");
  });

  it("conta só o que ESTA instância reivindicou (claim parcial)", async () => {
    arrangeGroups();
    state.claimResult = (ids) => Math.max(1, ids.length - 1);

    await runPendingReminderSweep(NOW);

    expect(state.notifiedPending.map((n) => n.count)).toEqual([2, 1]);
  });

  it("outra instância já lembrou (claim 0) ⇒ não envia", async () => {
    arrangeGroups();
    state.claimResult = () => 0;

    expect((await runPendingReminderSweep(NOW)).sent).toBe(0);
    expect(state.notifiedPending).toEqual([]);
  });

  it("enfileirar falha ⇒ devolve o claim e segue", async () => {
    arrangeGroups();
    state.notifyFails = true;

    const report = await runPendingReminderSweep(NOW);

    expect(report.sent).toBe(0);
    expect(state.released).toEqual([
      { kind: "pending", ids: ["a", "b", "c"] },
      { kind: "pending", ids: ["d"] },
    ]);
  });

  it("sem evento em andamento não consulta os grupos", async () => {
    state.events = [];

    expect(await runPendingReminderSweep(NOW)).toEqual({ candidates: 0, sent: 0 });
    expect(state.groupArgs).toBeNull();
  });
});

describe("passada do loop de manutenção", () => {
  it("roda as duas varreduras e só loga quando enviou algo", async () => {
    await runEvaluationNotificationSweeps();
    expect(console.log).not.toHaveBeenCalled();

    state.groups = [{ eventId: "e1", evaluatorId: "u1", evaluationIds: ["a"] }];
    const result = await runEvaluationNotificationSweeps();

    expect(result.pending.sent).toBe(1);
    expect(console.log).toHaveBeenCalledTimes(1);
  });
});
