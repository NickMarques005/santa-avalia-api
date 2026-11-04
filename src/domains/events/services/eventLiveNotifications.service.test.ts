import { beforeEach, describe, expect, it, vi } from "vitest";

/** Avisos do andamento: só com o evento em andamento e só para quem enxerga o andamento de todos (menos quem gerou o fato). */

const state = vi.hoisted(() => ({ event: null as any }));
const dispatch = vi.hoisted(() => vi.fn(async (_job: unknown) => undefined));

vi.mock("@domains/notifications/services/notification.service", () => ({ NotificationService: { dispatchNotification: dispatch } }));
vi.mock("../helpers/loadEventWithMembers.helper", () => ({ getEventWithMembers: vi.fn(async () => state.event) }));

import { notifyLiveEvent } from "./eventLiveNotifications.service";

const member = (id: string, extra: Record<string, unknown> = {}) => ({ id, uid: `uid-${id}`, ...extra });
const draft = { subType: "evaluation_started", title: "Avaliação iniciada", message: "msg", dedupeKey: "k1" } as const;

beforeEach(() => {
  vi.clearAllMocks();
  state.event = {
    id: "e1",
    name: "Feira",
    status: "in_progress",
    settings: { roles: { gestor: { canManageEvaluations: true }, comum: {} } },
    members: [
      member("org", { isOrganizer: true }),
      member("gestor", { role: "gestor" }),
      member("comum", { role: "comum" }),
      member("sem-papel"),
    ],
  };
});

describe("notifyLiveEvent", () => {
  it("avisa organizadores e quem gerencia avaliações, com o gatilho liveOnly e o evento no conteúdo", async () => {
    await notifyLiveEvent("e1", draft);

    const jobs = dispatch.mock.calls.map((c) => c[0] as { userId: string; trigger: string; content: unknown; dedupeKey: string });
    expect(jobs.map((job) => job.userId).sort()).toEqual(["gestor", "org"]);
    expect(jobs[0]).toMatchObject({ trigger: "live_event_update", dedupeKey: "k1", content: { eventId: "e1", eventName: "Feira" } });
  });

  it("quem gerou o fato não recebe o próprio aviso", async () => {
    await notifyLiveEvent("e1", draft, { excludeUserId: "gestor" });

    expect(dispatch.mock.calls.map((c) => (c[0] as { userId: string }).userId)).toEqual(["org"]);
  });

  it("fora de andamento ou sem evento, nada é enviado — e uma falha nunca sobe para quem chamou", async () => {
    state.event = { ...state.event, status: "closed" };
    await notifyLiveEvent("e1", draft);
    state.event = null;
    await notifyLiveEvent("e1", draft);
    expect(dispatch).not.toHaveBeenCalled();

    state.event = { id: "e1", name: "Feira", status: "in_progress", members: [member("org", { isOrganizer: true })] };
    dispatch.mockRejectedValueOnce(new Error("redis"));
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    await expect(notifyLiveEvent("e1", draft)).resolves.toBeUndefined();
  });
});
