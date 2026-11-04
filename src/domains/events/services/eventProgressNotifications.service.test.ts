import { beforeEach, describe, expect, it, vi } from "vitest";

/** Marcos/fases do checklist como notificação persistente (catch-up de quem estava offline). */

const dispatch = vi.hoisted(() => vi.fn(async () => undefined));
const findUnseen = vi.hoisted(() => vi.fn());
const findEvents = vi.hoisted(() => vi.fn());

vi.mock("@domains/notifications/services/notification.service", () => ({ NotificationService: { dispatchNotification: dispatch } }));
vi.mock("@domains/notifications/repositories/notification.repository", () => ({
  NotificationRepository: { findUnseenEventProgress: findUnseen, markEventProgressSeen: vi.fn() },
}));
vi.mock("../models/event.model", () => ({
  AcademicEventModel: { find: () => ({ select: () => ({ lean: findEvents }) }) },
}));

import { listUnseenEventProgress, notifyEventProgress } from "./eventProgressNotifications.service";

const event = { id: "e1", name: "Feira", organizerIds: ["org1"], memberIds: ["m1", "org1"] } as never;

type Call = { userId: string; trigger: string; dedupeKey: string; content: { metadata: Record<string, unknown> } };
const calls = () => dispatch.mock.calls.map((c) => c[0] as unknown as Call);

beforeEach(() => vi.clearAllMocks());

describe("notifyEventProgress", () => {
  it("grava um aviso in-app por pessoa (membros ∪ organizadores, sem duplicar) e por item", async () => {
    await notifyEventProgress(event, [
      { kind: "task", key: "members", completedTasks: 2, totalTasks: 9 },
      { kind: "phase", phase: 1, nextPhase: 2 },
    ]);

    expect(calls()).toHaveLength(4);
    expect(calls().every((c) => c.trigger === "event_progress")).toBe(true);
    const keys = calls().filter((c) => c.userId === "m1").map((c) => c.content.metadata.progressKey);
    expect(keys).toEqual(["task:members", "phase:1"]);
    expect(calls()[0].dedupeKey).toBe("event-progress:e1:task:members");
  });

  it("não despacha nada sem itens ou sem destinatários", async () => {
    await notifyEventProgress(event, []);
    await notifyEventProgress({ id: "e2", name: "x", organizerIds: [], memberIds: [] } as never, [
      { kind: "phase", phase: 1, nextPhase: 2 },
    ]);
    expect(dispatch).not.toHaveBeenCalled();
  });
});

describe("listUnseenEventProgress", () => {
  const doc = (id: string, eventId: string, progressKey: string) => ({
    _id: id,
    createdAt: new Date(),
    content: { eventId, eventName: "Feira", metadata: { progressKey, kind: "phase", phase: 1, nextPhase: 2 } },
  });

  it("só devolve avisos de eventos elegíveis (em andamento e do qual o usuário ainda faz parte)", async () => {
    findUnseen.mockResolvedValue([doc("n1", "e1", "phase:1"), doc("n2", "e2", "phase:1")]);
    findEvents.mockResolvedValue([{ _id: "e1" }]);

    const result = await listUnseenEventProgress({} as never);

    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({ id: "n1", eventId: "e1", progressKey: "phase:1", phase: 1 });
  });

  it("sem avisos pendentes nem consulta eventos", async () => {
    findUnseen.mockResolvedValue([]);
    expect(await listUnseenEventProgress({} as never)).toEqual([]);
    expect(findEvents).not.toHaveBeenCalled();
  });
});
