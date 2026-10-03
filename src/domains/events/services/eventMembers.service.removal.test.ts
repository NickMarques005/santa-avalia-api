import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * `removeMember`/`leaveEvent` liberam as avaliações de quem saiu (Fase 4a-5) DEPOIS de persistir a saída — com
 * repositórios e efeitos colaterais SUBSTITUÍDOS. A limpeza em si está em evaluatorRemoval.service.test.ts.
 */

const OID = (n: number) => n.toString(16).padStart(24, "0");
const EVENT = { id: OID(1), name: "Feira", memberIds: [OID(10), OID(11)], organizers: [{ id: OID(10), uid: "uid-org", name: "Org" }] } as any;

const state = vi.hoisted(() => ({
  log: [] as string[],
  released: [] as { eventId: string; userId: string }[],
  releaseFails: false,
}));

vi.mock("../repositories/eventMembers.repository", () => ({
  removeMemberFromEvent: vi.fn(async () => {
    state.log.push("removeMemberFromEvent");
    return { id: "event-1", name: "Feira" };
  }),
  deleteEventMembership: vi.fn(async () => {
    state.log.push("deleteEventMembership");
  }),
}));
vi.mock("@domains/evaluations/services/evaluatorRemoval.service", () => ({
  releaseEvaluationsOfRemovedEvaluator: vi.fn(async (eventId: string, userId: string) => {
    state.log.push("release");
    state.released.push({ eventId, userId });
    return state.releaseFails ? null : { deletedPending: 1, closedInProgress: 0, pulledAssignments: 1 };
  }),
}));
vi.mock("../../users/repositories/user.repository", () => ({
  findUserByUid: vi.fn(async (uid: string) => ({ _id: uid === "uid-saindo" ? OID(11) : OID(10), name: "Fulano" })),
}));
vi.mock("@domains/notifications/services/notification.service", () => ({ NotificationService: { dispatchNotification: vi.fn(async () => undefined) } }));
vi.mock("@domains/activities/services/eventActivity.service", () => ({ recordEventActivity: vi.fn(async () => undefined) }));
vi.mock("@domains/activities/repositories/eventActivity.repository", () => ({ countDistinctActiveActors: vi.fn() }));
vi.mock("@domains/activities/helpers/buildActivityActor.helper", () => ({ buildActivityActor: vi.fn(() => undefined) }));
vi.mock("../helpers/emitEventMemberSocket.helper", () => ({ emitEventMemberSocket: vi.fn() }));
vi.mock("../helpers/userCanBeEventOrganizer.helper", () => ({ userCanBeEventOrganizer: vi.fn() }));
vi.mock("./eventMainTasks.service", () => ({ checkAndNotifyMainTaskProgress: vi.fn() }));

import { leaveEvent, removeMember } from "./eventMembers.service";

beforeEach(() => {
  state.log = [];
  state.released = [];
  state.releaseFails = false;
});

describe("removeMember", () => {
  it("persiste a saída e DEPOIS libera as avaliações do membro removido", async () => {
    await removeMember(EVENT, "uid-org", OID(11));

    expect(state.log).toEqual(["removeMemberFromEvent", "deleteEventMembership", "release"]);
    expect(state.released).toEqual([{ eventId: EVENT.id, userId: OID(11) }]);
  });

  it("limpeza que falha (devolve null) não derruba a remoção", async () => {
    state.releaseFails = true;

    await expect(removeMember(EVENT, "uid-org", OID(11))).resolves.toBeDefined();
  });

  it("não é membro ⇒ 404 e não libera nada", async () => {
    await expect(removeMember(EVENT, "uid-org", OID(99))).rejects.toMatchObject({ statusCode: 404 });
    expect(state.released).toEqual([]);
  });
});

describe("leaveEvent", () => {
  it("persiste a saída e libera as avaliações de quem saiu", async () => {
    await expect(leaveEvent(EVENT, "uid-saindo")).resolves.toEqual({ left: true });

    expect(state.log).toEqual(["removeMemberFromEvent", "deleteEventMembership", "release"]);
    expect(state.released).toEqual([{ eventId: EVENT.id, userId: OID(11) }]);
  });

  it("o único organizador não pode sair ⇒ 400 e nada é liberado", async () => {
    await expect(leaveEvent(EVENT, "uid-org")).rejects.toMatchObject({ statusCode: 400 });
    expect(state.released).toEqual([]);
    expect(state.log).toEqual([]);
  });
});
