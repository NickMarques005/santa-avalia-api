import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * `getLiveAlerts` com leitura de grupos e presença SUBSTITUÍDAS: prova o portão de permissão (só quem gerencia),
 * que fora de `in_progress` nada é carregado, e que Redis fora do ar suprime a ausência em vez de acusar todos.
 */

const state = vi.hoisted(() => ({
  scoped: false,
  groupCalls: 0,
  presenceFails: false,
  online: [] as string[],
  lastSeen: {} as Record<string, number>,
}));

vi.mock("./eventLiveEvaluations.service", () => ({
  resolveLiveEvaluationScope: vi.fn(() => ({ scoped: state.scoped, evaluatorId: null })),
  loadLiveEvaluationGroups: vi.fn(async () => {
    state.groupCalls += 1;
    const start = new Date(Date.now() - 60 * 60_000).toISOString();
    const end = new Date(Date.now() + 60 * 60_000).toISOString();
    return {
      groups: [
        {
          occurrence: { id: "s1", eventId: "ev1", slotId: null, startsAt: start, endsAt: end, status: "scheduled", meta: { title: "Sessão A" } },
          temporalState: "active",
          isUnassigned: false,
          projects: [
            {
              projectId: "p1",
              projectName: "Robô",
              projectImageUrl: null,
              disciplines: [],
              formAssignments: [
                {
                  formAssignment: { id: "fa1", formId: "f1", projectId: "p1", eventId: "ev1", gradedEvaluators: [{ userId: "u1", name: "Ana", role: "evaluator", scheduledAt: null }], accessMode: "restricted", restrictedToSessionPeriod: true, relativeWeight: null, createdAt: null },
                  formName: "Rubrica",
                  evaluators: [
                    {
                      evaluator: { userId: "u1", name: "Ana", role: "evaluator", scheduledAt: null },
                      evaluation: { id: "e1", contextType: "event", eventId: "ev1", formId: "f1", projectId: "p1", formAssignmentId: "fa1", evaluatorId: "u1", round: 1, status: "in_progress", scheduledAt: null, lockedAt: null, lockedById: null, createdAt: null, updatedAt: null },
                    },
                  ],
                  aggregateStatus: "in_progress",
                },
              ],
            },
          ],
        },
      ],
      unassigned: null,
    };
  }),
}));
vi.mock("@resources/socket/presence/eventPresence", () => ({
  eventPresence: {
    getPresenceSnapshot: vi.fn(async () => {
      if (state.presenceFails) throw new Error("redis fora");
      return { onlineCount: state.online.length, onlineMembers: state.online.map((id) => ({ id, name: id, avatar: null })) };
    }),
    getLastSeenByUser: vi.fn(async () => state.lastSeen),
  },
}));

import { getLiveAlerts } from "./eventLiveAlerts.service";

const event = (over: object = {}) =>
  ({ id: "ev1", status: "in_progress", lifecycle: {}, members: [], ...over }) as never;

beforeEach(() => {
  state.scoped = false;
  state.groupCalls = 0;
  state.presenceFails = false;
  state.online = [];
  state.lastSeen = {};
});

describe("getLiveAlerts", () => {
  it("quem não gerencia recebe 403 e nada é lido", async () => {
    state.scoped = true;
    await expect(getLiveAlerts(event(), "uid-x")).rejects.toMatchObject({ statusCode: 403, code: "INSUFFICIENT_EVENT_PERMISSION" });
    expect(state.groupCalls).toBe(0);
  });

  it("organizador/gestor: deriva os alertas da sessão ativa (avaliador sem conexão há 60 min)", async () => {
    state.lastSeen = { u1: Date.now() - 30 * 60_000 };
    const result = await getLiveAlerts(event(), "uid-org");

    expect(result.presenceAvailable).toBe(true);
    expect(result.absentAfterMinutes).toBe(10);
    expect(result.alerts.map((a) => a.id)).toEqual(["evaluator_absent:s1:u1"]);
    expect(Date.parse(result.generatedAt)).toBeGreaterThan(0);
  });

  it("avaliador online não gera alerta", async () => {
    state.online = ["u1"];
    expect((await getLiveAlerts(event(), "uid-org")).alerts).toEqual([]);
  });

  it("Redis fora do ar: suprime a ausência, avisa presenceAvailable=false e mantém o resto", async () => {
    state.presenceFails = true;
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);

    const result = await getLiveAlerts(event({ lifecycle: { lastTransitionError: { kind: "complete", message: "mongo caiu", at: "2026-10-10T12:00:00.000Z", attempts: 5 } } }), "uid-org");

    expect(result.presenceAvailable).toBe(false);
    expect(result.alerts.map((a) => a.kind)).toEqual(["lifecycle_error"]); // sem acusar o Ana de ausente
    spy.mockRestore();
  });

  it("fora de in_progress não carrega grupos nem presença; só a falha de transição aparece", async () => {
    const result = await getLiveAlerts(
      event({ status: "upcoming", lifecycle: { lastTransitionError: { kind: "start", message: "boom", at: "2026-10-10T12:00:00.000Z", attempts: 1 } } }),
      "uid-org",
    );

    expect(state.groupCalls).toBe(0);
    expect(result.presenceAvailable).toBe(true);
    expect(result.alerts.map((a) => a.id)).toEqual(["lifecycle_error:start"]);
  });
});
