import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * `getEventLive` com Mongo/Redis SUBSTITUÍDOS: prova a montagem do contrato (painel, usuário, sessões, presença) e as
 * duas regras de segurança — `lifecycle` só para quem gerencia e Redis fora do ar não derruba o live.
 */

const state = vi.hoisted(() => ({
  statusRows: [] as { projectId: string; status: string; count: number }[],
  evaluators: 0,
  userRows: [] as { projectId: string; count: number }[],
  sessions: [] as Record<string, unknown>[],
  presence: { onlineCount: 0, onlineMembers: [] as { id: string; name: string; avatar: string | null }[] },
  presenceFails: false,
  lifecycleCalls: 0,
  userQueries: [] as string[],
}));

vi.mock("@domains/evaluations/repositories/evaluations.repository", () => ({
  EvaluationsRepository: {
    aggregateStatusByProjectForEvent: vi.fn(async () => state.statusRows),
    countDistinctEvaluatorsForEvent: vi.fn(async () => state.evaluators),
    aggregateNotStartedByAssignmentForEvent: vi.fn(async () => []),
    findFormAssignmentIdsWithStatuses: vi.fn(async () => new Set<string>()),
    aggregateCompletedByProjectForEvaluator: vi.fn(async (_eventId: string, evaluatorId: string) => {
      state.userQueries.push(evaluatorId);
      return state.userRows;
    }),
  },
}));
vi.mock("@domains/formAssignments/repositories/formAssignment.repository", () => ({
  FormAssignmentRepository: { findRawByEvent: vi.fn(async () => []) },
}));
vi.mock("@domains/projects/repositories/project.repository", () => ({
  findActiveProjectIdsByEventId: vi.fn(async () => new Set<string>()),
}));
vi.mock("@domains/eventSessions/repositories/eventSession.repository", () => ({
  EventSessionRepository: { findAllByEventId: vi.fn(async () => state.sessions) },
}));
vi.mock("@resources/socket/presence/eventPresence", () => ({
  eventPresence: {
    getPresenceSnapshot: vi.fn(async () => {
      if (state.presenceFails) throw new Error("redis fora");
      return state.presence;
    }),
  },
}));
vi.mock("../helpers/eventViewResources.helper", () => ({
  buildProjectsBucket: vi.fn(async () => ({ items: [], total: 2 })),
  buildDisciplinesBucket: vi.fn(async () => ({ items: [], total: 0 })),
}));
vi.mock("./eventTransition.service", () => ({
  getEventLifecycleInfo: vi.fn(async () => {
    state.lifecycleCalls += 1;
    return { status: "in_progress", pendingEvaluations: { total: 2 } };
  }),
}));

import { getEventLive } from "./eventLive.service";

const baseEvent = () =>
  ({
    id: "ev1",
    name: "Feira de Ciências",
    slug: "feira-de-ciencias",
    status: "in_progress",
    isPublished: true,
    effectiveStartAt: "2026-10-10T12:00:00.000Z",
    effectiveEndAt: "2026-10-10T20:00:00.000Z",
    extendedEndAt: "2026-10-10T21:00:00.000Z",
    actualStartAt: "2026-10-10T12:05:00.000Z",
    actualEndAt: null,
    publishedAt: "2026-10-01T10:00:00.000Z",
    createdAt: "2026-09-20T10:00:00.000Z",
    updatedAt: "2026-10-10T12:05:00.000Z",
    memberIds: ["m1", "m2", "m3"],
    projectIds: ["p1", "p2"],
    image: { url: "https://img/evento.png" },
    period: { timezone: "America/Sao_Paulo", slots: [{ id: "slot-1", meta: { title: "Manhã" } }] },
    members: [
      { id: "m1", uid: "uid-org", name: "Org", avatar: null, role: "professor", isOrganizer: true },
      { id: "m2", uid: "uid-eval", name: "Avaliadora", avatar: null, role: "evaluator" },
    ],
    settings: { roles: { evaluator: { canGrade: true } }, evaluation: { anonymous: false }, registration: { enabled: true } },
  }) as never;

beforeEach(() => {
  state.statusRows = [
    { projectId: "p1", status: "completed", count: 2 },
    { projectId: "p2", status: "in_progress", count: 1 },
  ];
  state.evaluators = 2;
  state.userRows = [{ projectId: "p1", count: 2 }];
  state.sessions = [
    { _id: "s2", eventId: "ev1", slotId: "slot-1", startsAt: new Date("2026-10-10T18:00:00Z"), endsAt: new Date("2026-10-10T19:00:00Z"), orphaned: false },
    { _id: "s1", eventId: "ev1", slotId: "slot-1", startsAt: new Date("2026-10-10T12:00:00Z"), endsAt: new Date("2026-10-10T13:00:00Z"), orphaned: false },
    { _id: "so", eventId: "ev1", slotId: "slot-1", startsAt: new Date("2026-10-09T12:00:00Z"), endsAt: new Date("2026-10-09T13:00:00Z"), orphaned: true },
  ];
  state.presence = { onlineCount: 1, onlineMembers: [{ id: "m2", name: "Avaliadora", avatar: null }] };
  state.presenceFails = false;
  state.lifecycleCalls = 0;
  state.userQueries = [];
});

describe("getEventLive", () => {
  it("monta o contrato do live: evento, painel, usuário, presença e ocorrências", async () => {
    const live = await getEventLive(baseEvent(), "uid-eval");

    expect(live).toMatchObject({
      id: "ev1",
      name: "Feira de Ciências",
      slug: "feira-de-ciencias",
      status: "in_progress",
      imageUrl: "https://img/evento.png",
      effectiveStartAt: "2026-10-10T12:00:00.000Z",
      extendedEndAt: "2026-10-10T21:00:00.000Z",
      startedAt: "2026-10-10T12:05:00.000Z",
      completedAt: null,
      publishedAt: "2026-10-01T10:00:00.000Z",
      memberCount: 3,
      projectCount: 2,
      activeNowCount: 1,
      onlineMembers: [{ id: "m2", name: "Avaliadora", avatar: null }],
      dashboard: { totalScheduledEvaluations: 3, completedCount: 2, inProgressCount: 1, evaluatedProjectCount: 1, evaluatorCount: 2 },
      userStats: { evaluationsCompletedByUser: 2, projectsEvaluatedByUser: 1 },
      createdAt: "2026-09-20T10:00:00.000Z",
    });
    expect(live.members.map((m) => m.id)).toEqual(["m1", "m2"]); // organizador primeiro
    expect(live.occurrences.map((o) => o.id)).toEqual(["s1", "s2"]); // sem a órfã, por início
    expect(live.occurrences[0]).toMatchObject({ status: "scheduled", timezone: "America/Sao_Paulo", meta: { title: "Manhã" } });
    expect(live.settings).toEqual({ evaluation: { anonymous: false } }); // só o que o live usa
  });

  it("estatísticas pessoais são do usuário logado (id do membro, não o uid)", async () => {
    await getEventLive(baseEvent(), "uid-eval");
    expect(state.userQueries).toEqual(["m2"]);
  });

  it("lifecycle só vai para quem pode gerenciar o ciclo de vida", async () => {
    const asEvaluator = await getEventLive(baseEvent(), "uid-eval");
    expect(asEvaluator.permissions.canManageLifecycle).toBe(false);
    expect(asEvaluator.lifecycle).toBeNull();
    expect(state.lifecycleCalls).toBe(0);

    const asOrganizer = await getEventLive(baseEvent(), "uid-org");
    expect(asOrganizer.permissions).toMatchObject({ isOrganizer: true, canManageLifecycle: true });
    expect(asOrganizer.lifecycle).toMatchObject({ status: "in_progress" });
    expect(state.lifecycleCalls).toBe(1);
  });

  it("Redis fora do ar: o live abre sem 'online agora' em vez de falhar", async () => {
    state.presenceFails = true;
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);

    const live = await getEventLive(baseEvent(), "uid-eval");
    expect(live.activeNowCount).toBe(0);
    expect(live.onlineMembers).toEqual([]);
    expect(live.dashboard.totalScheduledEvaluations).toBe(3); // o resto segue normal
    spy.mockRestore();
  });

  it("evento sem sessões, sem avaliações e sem datas reais devolve estruturas vazias, não undefined", async () => {
    state.statusRows = [];
    state.evaluators = 0;
    state.userRows = [];
    state.sessions = [];
    const event = { ...(baseEvent() as object), extendedEndAt: null, actualStartAt: null, publishedAt: null, projectIds: undefined } as never;

    const live = await getEventLive(event, "uid-eval");
    expect(live.occurrences).toEqual([]);
    expect(live.dashboard.totalScheduledEvaluations).toBe(0);
    expect(live).toMatchObject({ extendedEndAt: null, startedAt: null, publishedAt: null, projectCount: 2 });
  });
});
