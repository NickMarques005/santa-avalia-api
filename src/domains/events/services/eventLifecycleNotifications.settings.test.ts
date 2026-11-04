import { beforeEach, describe, expect, it, vi } from "vitest";

/** `settings.notifications` do evento: quem é "organização" (notifyRoles) e os avisos que o evento pode desligar (reminders). */

const dispatch = vi.hoisted(() => vi.fn(async () => undefined));
const evaluators = vi.hoisted(() => vi.fn());
const pendingRows = vi.hoisted(() => vi.fn());
const roleManagers = vi.hoisted(() => vi.fn());

vi.mock("@domains/notifications/services/notification.service", () => ({ NotificationService: { dispatchNotification: dispatch } }));
vi.mock("@domains/evaluations/repositories/evaluations.repository", () => ({
  EvaluationsRepository: { findEvaluatorIdsByEvent: evaluators, countByEvaluatorAndStatusForEvent: pendingRows },
}));
vi.mock("@domains/users/repositories/user.repository", () => ({ findUserIdsByRoles: roleManagers }));
vi.mock("@domains/projects/services/projectAuthors.service", () => ({ findProjectAuthorsByEvent: vi.fn() }));

import { notifyEventEndingSoon, notifyEventReminder, notifyEventStarted } from "./eventLifecycleNotifications.service";

const baseEvent = {
  id: "e1",
  name: "Feira de Ciências",
  organizerIds: ["org1"],
  memberIds: ["m1", "g1", "org1"],
  effectiveStartAt: "2026-10-10T12:00:00.000Z",
  effectiveEndAt: "2026-10-10T18:00:00.000Z",
};
const withSettings = (settings: unknown) => ({ ...baseEvent, settings }) as never;

type Call = { userId: string; trigger: string };
const calls = () => dispatch.mock.calls.map((c) => c[0] as unknown as Call);
const to = (trigger: string) => calls().filter((c) => c.trigger === trigger).map((c) => c.userId);

beforeEach(() => {
  vi.clearAllMocks();
  evaluators.mockResolvedValue(["ev1"]);
  roleManagers.mockResolvedValue(["g1"]);
  pendingRows.mockResolvedValue([{ evaluatorId: "ev1", status: "available", count: 2 }]);
});

describe("notifyRoles — quem recebe os avisos de gestão", () => {
  it("organizadores + membros com cargo em notifyRoles (padrão: administrador e gerente) + avaliadores no lembrete de 1h", async () => {
    await notifyEventReminder(withSettings(undefined), "1h");

    expect(roleManagers).toHaveBeenCalledWith(["m1", "g1", "org1"], ["administrador", "gerente"]);
    expect(to("event_reminder_1h").sort()).toEqual(["ev1", "g1", "org1"]);
  });

  it("notifyRoles configurado vale no lugar do padrão; [] deixa só os organizadores", async () => {
    await notifyEventReminder(withSettings({ notifications: { notifyRoles: ["gerente"] } }), "1h");
    expect(roleManagers).toHaveBeenLastCalledWith(["m1", "g1", "org1"], ["gerente"]);

    roleManagers.mockResolvedValue([]);
    await notifyEventReminder(withSettings({ notifications: { notifyRoles: [] } }), "1h");
    expect(roleManagers).toHaveBeenLastCalledWith(["m1", "g1", "org1"], []);
  });

  it("o resumo do 'falta pouco' vai para a mesma organização", async () => {
    await notifyEventEndingSoon(withSettings(undefined));

    expect(to("event_ending_soon").sort()).toEqual(["ev1", "g1", "org1"]);
  });
});

describe("reminders — avisos que o evento pode desligar", () => {
  it("beforeStart=false: nem o lembrete de 24h nem o de 1h", async () => {
    const event = withSettings({ notifications: { reminders: { beforeStart: false } } });

    await notifyEventReminder(event, "24h");
    await notifyEventReminder(event, "1h");

    expect(dispatch).not.toHaveBeenCalled();
  });

  it("beforeStart ausente (evento antigo) continua enviando", async () => {
    await notifyEventReminder(withSettings({ notifications: { notifyRoles: [] } }), "24h");

    expect(to("event_reminder_24h").length).toBeGreaterThan(0);
  });

  it("endingSoon=false: nenhum aviso de 'falta pouco' (e nem consulta as pendências)", async () => {
    await notifyEventEndingSoon(withSettings({ notifications: { reminders: { endingSoon: false } } }));

    expect(dispatch).not.toHaveBeenCalled();
    expect(pendingRows).not.toHaveBeenCalled();
  });
});

describe("notifyEventStarted — aviso que vira popup no front", () => {
  it("todos os envolvidos recebem o aviso com progressKey, imagem e local (banner do popup)", async () => {
    const event = { ...baseEvent, image: { url: "https://img/banner.jpg" }, location: { name: "Auditório" } } as never;

    await notifyEventStarted(event, { manual: false });

    expect(to("event_started").sort()).toEqual(["ev1", "g1", "org1"]);
    expect(to("event_started_info")).toEqual(["m1"]);
    for (const [job] of dispatch.mock.calls) {
      expect((job as unknown as { content: { metadata: unknown } }).content.metadata).toEqual({
        progressKey: "event-started",
        kind: "event_started",
        imageUrl: "https://img/banner.jpg",
        locationName: "Auditório",
      });
    }
  });
});
