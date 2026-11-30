import { beforeEach, describe, expect, it, vi } from "vitest";

/** Varredura de "sessão começou / foi concluída": reivindica o marcador, registra uma vez e devolve o marcador se o registro falhar. */

const state = vi.hoisted(() => ({
    events: [] as any[],
    sessions: [] as any[],
    claimed: true,
}));
const record = vi.hoisted(() => vi.fn(async (_input: unknown) => undefined));
const notify = vi.hoisted(() => vi.fn(async () => undefined));
const claim = vi.hoisted(() => vi.fn());
const release = vi.hoisted(() => vi.fn());

vi.mock("../models/event.model", () => ({
    AcademicEventModel: { find: () => ({ select: () => ({ lean: () => ({ exec: async () => state.events }) }) }) },
}));
// As escritas de sessão moram no repository do domínio eventSessions, que importa o model como default.
vi.mock("@domains/eventSessions/models/eventSession.model", () => {
    const EventSessionModel = {
        find: (query: Record<string, unknown>) => ({
            lean: () => ({ exec: async () => ("startedActivityAt" in query ? state.sessions.filter((s) => !s.started) : []) }),
        }),
        findOneAndUpdate: (...args: unknown[]) => ({ lean: () => ({ exec: async () => (claim(...args), state.claimed ? { _id: "s1" } : null) }) }),
        updateOne: (...args: unknown[]) => ({ exec: async () => release(...args) }),
    };
    return { EventSessionModel, default: EventSessionModel };
});
vi.mock("@domains/activities/services/eventActivity.service", () => ({ recordEventActivity: record }));
vi.mock("./eventLiveNotifications.service", () => ({ notifyLiveEvent: notify }));

import { runSessionActivitySweep } from "./eventSessionActivity.service";

const NOW = new Date("2026-10-30T15:00:00Z");

beforeEach(() => {
    vi.clearAllMocks();
    state.claimed = true;
    state.events = [{ _id: "e1", name: "Feira", period: { slots: [{ id: "slot1", meta: { title: "Manhã de Demonstrações" } }] } }];
    state.sessions = [{ _id: "s1", eventId: "e1", slotId: "slot1", title: null, startsAt: new Date("2026-10-30T14:00:00Z") }];
});

describe("runSessionActivitySweep", () => {
    it("sem evento em andamento, não faz nada", async () => {
        state.events = [];
        expect(await runSessionActivitySweep(NOW)).toEqual({ started: 0, completed: 0 });
        expect(record).not.toHaveBeenCalled();
    });

    it("registra 'começou' com o título herdado do slot, no escopo do evento", async () => {
        const report = await runSessionActivitySweep(NOW);

        expect(report.started).toBe(1);
        expect(record).toHaveBeenCalledWith(
            expect.objectContaining({ eventId: "e1", kind: "session-started", scope: "event-info", resources: { resourceId: "s1" } }),
        );
        expect((record.mock.calls[0][0] as { message: string }).message).toContain("Manhã de Demonstrações");
        expect(notify).toHaveBeenCalledWith(
            "e1",
            expect.objectContaining({ subType: "session_started", dedupeKey: "live-session-started:s1" }),
        );
    });

    it("o título da própria sessão vale sobre o do slot", async () => {
        state.sessions[0].title = "Sessão Única";
        await runSessionActivitySweep(NOW);
        expect((record.mock.calls[0][0] as { message: string }).message).toContain("Sessão Única");
    });

    it("quem perde a reivindicação (outra instância) não registra", async () => {
        state.claimed = false;
        expect((await runSessionActivitySweep(NOW)).started).toBe(0);
        expect(record).not.toHaveBeenCalled();
    });

    it("falha ao registrar devolve o marcador para a próxima passada", async () => {
        record.mockRejectedValueOnce(new Error("mongo"));
        vi.spyOn(console, "error").mockImplementation(() => undefined);

        expect((await runSessionActivitySweep(NOW)).started).toBe(0);
        expect(release).toHaveBeenCalledWith({ _id: "s1" }, { $set: { startedActivityAt: null } });
        expect(notify).not.toHaveBeenCalled();
    });
});
