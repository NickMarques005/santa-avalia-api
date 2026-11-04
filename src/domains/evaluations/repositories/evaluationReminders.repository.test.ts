import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Consultas dos avisos ao avaliador (Fase 4a-7) com o Mongo SUBSTITUÍDO: prova os filtros exatos — são eles que garantem
 * "só evento em andamento", "só vínculo restrito", "só quem ainda não foi avisado" e a reivindicação atômica.
 */

const OID = (n: number) => n.toString(16).padStart(24, "0");

const mocks = vi.hoisted(() => ({
  eventFind: vi.fn(),
  sessionFind: vi.fn(),
  assignmentFind: vi.fn(),
  formAssignmentFind: vi.fn(),
  evaluationFind: vi.fn(),
  evaluationUpdateMany: vi.fn(),
  evaluationAggregate: vi.fn(),
}));

const chain = (rows: unknown) => ({ select: () => ({ lean: () => ({ exec: async () => rows }) }) });
const updateResult = (modifiedCount: number) => ({ exec: async () => ({ modifiedCount }) });

vi.mock("@domains/events/models/event.model", () => ({ AcademicEventModel: { find: mocks.eventFind } }));
vi.mock("@domains/eventSessions/models/eventSession.model", () => ({ EventSessionModel: { find: mocks.sessionFind } }));
vi.mock("@domains/eventSessions/models/projectSessionAssignment.model", () => ({ ProjectSessionAssignmentModel: { find: mocks.assignmentFind } }));
vi.mock("@domains/formAssignments/models/formAssignment.model", () => ({ FormAssignmentModel: { find: mocks.formAssignmentFind } }));
vi.mock("../models/evaluation.model", () => ({
  EvaluationModel: { find: mocks.evaluationFind, updateMany: mocks.evaluationUpdateMany, aggregate: mocks.evaluationAggregate },
}));

import {
  claimAvailableNotice,
  claimPendingReminder,
  findActiveSessions,
  findLiveEvents,
  findPendingReminderGroups,
  findRestrictedAssignmentIds,
  findScheduledAwaitingNotice,
  findSessionAssignments,
  releaseAvailableNotice,
  releasePendingReminder,
} from "./evaluationReminders.repository";

const NOW = new Date("2026-10-10T12:00:00.000Z");
const ids = (list: unknown[]) => list.map(String);

beforeEach(() => vi.clearAllMocks());

describe("findLiveEvents", () => {
  it("só evento EM ANDAMENTO, vivo e não arquivado; devolve id e nome", async () => {
    const settings = { notifications: { reminders: { pendingEvaluations: false } } };
    mocks.eventFind.mockReturnValue(chain([{ _id: OID(1), name: "Feira", settings }, { _id: OID(2) }]));

    const events = await findLiveEvents();

    expect(mocks.eventFind).toHaveBeenCalledWith({ status: "in_progress", isDeleted: { $ne: true }, isArchived: { $ne: true } });
    expect(events).toEqual([
      { id: OID(1), name: "Feira", settings: { notifications: { reminders: { pendingEvaluations: false } } } },
      { id: OID(2), name: "" },
    ]);
  });
});

describe("findActiveSessions", () => {
  it("sessões desses eventos que estão ACONTECENDO agora (início ≤ agora < fim), sem desatualizadas", async () => {
    mocks.sessionFind.mockReturnValue(chain([{ _id: OID(5), eventId: OID(1), title: "Manhã" }, { _id: OID(6), eventId: OID(1) }]));

    const sessions = await findActiveSessions([OID(1)], NOW);

    const [filter] = mocks.sessionFind.mock.calls[0] as unknown as [Record<string, any>];
    expect(ids(filter.eventId.$in)).toEqual([OID(1)]);
    expect(filter.startsAt).toEqual({ $lte: NOW });
    expect(filter.endsAt).toEqual({ $gt: NOW });
    expect(filter.orphaned).toEqual({ $ne: true });
    expect(sessions).toEqual([
      { id: OID(5), eventId: OID(1), title: "Manhã" },
      { id: OID(6), eventId: OID(1), title: null },
    ]);
  });

  it("sem eventos não consulta o banco", async () => {
    await expect(findActiveSessions([], NOW)).resolves.toEqual([]);
    expect(mocks.sessionFind).not.toHaveBeenCalled();
  });
});

describe("findSessionAssignments / findRestrictedAssignmentIds", () => {
  it("designações das sessões dadas; vazio não consulta", async () => {
    mocks.assignmentFind.mockReturnValue(chain([{ eventSessionId: OID(5), formAssignmentId: OID(9) }]));

    expect(await findSessionAssignments([OID(5)])).toEqual([{ sessionId: OID(5), formAssignmentId: OID(9) }]);
    expect(ids(mocks.assignmentFind.mock.calls[0][0].eventSessionId.$in)).toEqual([OID(5)]);

    mocks.assignmentFind.mockClear();
    expect(await findSessionAssignments([])).toEqual([]);
    expect(mocks.assignmentFind).not.toHaveBeenCalled();
  });

  it("só os vínculos RESTRITOS ao período da sessão", async () => {
    mocks.formAssignmentFind.mockReturnValue(chain([{ _id: OID(9) }]));

    const restricted = await findRestrictedAssignmentIds([OID(9), OID(10)]);

    expect([...restricted]).toEqual([OID(9)]);
    const [filter] = mocks.formAssignmentFind.mock.calls[0] as unknown as [Record<string, any>];
    expect(filter.restrictedToSessionPeriod).toBe(true);
    expect(ids(filter._id.$in)).toEqual([OID(9), OID(10)]);
    expect((await findRestrictedAssignmentIds([])).size).toBe(0);
  });
});

describe("#15 — findScheduledAwaitingNotice / claim / release", () => {
  it("só avaliação `scheduled`, não descartada e SEM o marcador, dos vínculos dados", async () => {
    mocks.evaluationFind.mockReturnValue(chain([{ _id: OID(20), evaluatorId: OID(30), eventId: OID(1), formAssignmentId: OID(9) }]));

    const rows = await findScheduledAwaitingNotice([OID(9)]);

    const [filter] = mocks.evaluationFind.mock.calls[0] as unknown as [Record<string, any>];
    expect(ids(filter.formAssignmentId.$in)).toEqual([OID(9)]);
    expect(filter.status).toBe("scheduled");
    expect(filter.discarded).toEqual({ $ne: true });
    expect(filter.availableNotifiedAt).toBeNull();
    expect(rows).toEqual([{ evaluationId: OID(20), evaluatorId: OID(30), eventId: OID(1), formAssignmentId: OID(9) }]);
    expect(await findScheduledAwaitingNotice([])).toEqual([]);
  });

  it("o claim só casa avaliação ainda `scheduled` e sem marcador, e grava o marcador; devolve quantas ganhou", async () => {
    mocks.evaluationUpdateMany.mockReturnValue(updateResult(2));

    const claimed = await claimAvailableNotice([OID(20), OID(21)], NOW);

    expect(claimed).toBe(2);
    const [filter, update] = mocks.evaluationUpdateMany.mock.calls[0] as unknown as [Record<string, any>, Record<string, any>];
    expect(ids(filter._id.$in)).toEqual([OID(20), OID(21)]);
    expect(filter.status).toBe("scheduled");
    expect(filter.availableNotifiedAt).toBeNull();
    expect(update).toEqual({ $set: { availableNotifiedAt: NOW } });
    expect(await claimAvailableNotice([], NOW)).toBe(0);
  });

  it("devolver o claim só desfaz o NOSSO marcador (availableNotifiedAt === now)", async () => {
    mocks.evaluationUpdateMany.mockReturnValue(updateResult(1));

    await releaseAvailableNotice([OID(20)], NOW);

    const [filter, update] = mocks.evaluationUpdateMany.mock.calls[0] as unknown as [Record<string, any>, Record<string, any>];
    expect(filter.availableNotifiedAt).toBe(NOW);
    expect(update).toEqual({ $set: { availableNotifiedAt: null } });

    mocks.evaluationUpdateMany.mockClear();
    await releaseAvailableNotice([], NOW);
    expect(mocks.evaluationUpdateMany).not.toHaveBeenCalled();
  });
});

describe("#16 — findPendingReminderGroups / claim / release", () => {
  const cutoffs = { createdBefore: new Date("2026-10-10T09:00:00Z"), remindedBefore: new Date("2026-10-09T12:00:00Z") };

  it("agrega por evento×avaliador só avaliação ABERTA, não descartada, com ≥3 h, e só grupos sem lembrete nas últimas 24 h", async () => {
    mocks.evaluationAggregate.mockResolvedValue([{ _id: { eventId: OID(1), evaluatorId: OID(30) }, ids: [OID(20), OID(21)] }]);

    const groups = await findPendingReminderGroups([OID(1)], cutoffs, 200);

    expect(groups).toEqual([{ eventId: OID(1), evaluatorId: OID(30), evaluationIds: [OID(20), OID(21)] }]);
    const [pipeline] = mocks.evaluationAggregate.mock.calls[0] as unknown as [Record<string, any>[]];
    const match = pipeline[0].$match;
    expect(ids(match.eventId.$in)).toEqual([OID(1)]);
    expect(match.$or).toEqual([{ status: { $in: ["available", "in_progress"] } }, { status: "scheduled", availableNotifiedAt: { $ne: null } }]);
    expect(match.discarded).toEqual({ $ne: true });
    expect(match.createdAt).toEqual({ $lte: cutoffs.createdBefore });
    expect(pipeline[1].$group._id).toEqual({ eventId: "$eventId", evaluatorId: "$evaluatorId" });
    expect(pipeline[1].$group.lastReminderAt).toEqual({ $max: "$pendingReminderSentAt" });
    expect(pipeline[2].$match).toEqual({ $or: [{ lastReminderAt: null }, { lastReminderAt: { $lte: cutoffs.remindedBefore } }] });
    expect(pipeline[3]).toEqual({ $limit: 200 });
  });

  it("sem eventos não consulta o banco", async () => {
    await expect(findPendingReminderGroups([], cutoffs, 200)).resolves.toEqual([]);
    expect(mocks.evaluationAggregate).not.toHaveBeenCalled();
  });

  it("o claim só casa avaliação aberta SEM lembrete recente e grava o marcador", async () => {
    mocks.evaluationUpdateMany.mockReturnValue(updateResult(3));

    const claimed = await claimPendingReminder([OID(20)], NOW, cutoffs.remindedBefore);

    expect(claimed).toBe(3);
    const [filter, update] = mocks.evaluationUpdateMany.mock.calls[0] as unknown as [Record<string, any>, Record<string, any>];
    // aberta = available/in_progress OU scheduled que já abriu (atrasadas entram até o evento acabar) E sem lembrete recente
    expect(filter.$and).toEqual([
      { $or: [{ status: { $in: ["available", "in_progress"] } }, { status: "scheduled", availableNotifiedAt: { $ne: null } }] },
      { $or: [{ pendingReminderSentAt: null }, { pendingReminderSentAt: { $lte: cutoffs.remindedBefore } }] },
    ]);
    expect(update).toEqual({ $set: { pendingReminderSentAt: NOW } });
    expect(await claimPendingReminder([], NOW, cutoffs.remindedBefore)).toBe(0);
  });

  it("devolver o claim só desfaz o NOSSO marcador", async () => {
    mocks.evaluationUpdateMany.mockReturnValue(updateResult(1));

    await releasePendingReminder([OID(20)], NOW);

    const [filter, update] = mocks.evaluationUpdateMany.mock.calls[0] as unknown as [Record<string, any>, Record<string, any>];
    expect(filter.pendingReminderSentAt).toBe(NOW);
    expect(update).toEqual({ $set: { pendingReminderSentAt: null } });
  });
});
