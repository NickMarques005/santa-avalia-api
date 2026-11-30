import { beforeEach, describe, expect, it, vi } from "vitest";

/** "Todas as avaliações concluídas": só com o evento em andamento, nada aberto, ao menos uma enviada — e uma vez só até algo reabrir. */

const state = vi.hoisted(() => ({
    event: { name: "Feira", status: "in_progress" } as any,
    open: 0,
    completed: 3,
    accepting: 0,
    lastDone: null as Date | null,
    lastReopened: null as Date | null,
}));
const record = vi.hoisted(() => vi.fn(async () => undefined));
const notify = vi.hoisted(() => vi.fn(async () => undefined));

vi.mock("@domains/events/models/event.model", () => ({
    AcademicEventModel: { findById: () => ({ select: () => ({ lean: () => ({ exec: async () => state.event }) }) }) },
}));
vi.mock("@domains/events/services/eventLiveDashboard.service", () => ({
    loadLiveDashboard: vi.fn(async () => ({
        completedCount: state.completed,
        pendingCount: state.open,
        overdueCount: 0,
        inProgressCount: 0,
        openAwaitingCount: 0,
        unassignedAssignmentCount: 0,
        openAcceptingCount: state.accepting,
    })),
}));
vi.mock("@domains/activities/services/eventActivity.service", () => ({ recordEventActivity: record }));
vi.mock("@domains/events/services/eventLiveNotifications.service", () => ({ notifyLiveEvent: notify }));
vi.mock("@domains/activities/repositories/eventActivity.repository", () => ({
    findLatestEventActivityOfKinds: vi.fn(async (_id: string, kinds: string[]) => {
        const at = kinds.includes("event-all-evaluations-completed") ? state.lastDone : state.lastReopened;
        return at ? { createdAt: at } : null;
    }),
}));

import { recordAllEvaluationsCompletedIfDone } from "./evaluationLiveActivity.service";

beforeEach(() => {
    vi.clearAllMocks();
    Object.assign(state, { event: { name: "Feira", status: "in_progress" }, open: 0, completed: 3, accepting: 0, lastDone: null, lastReopened: null });
});

describe("recordAllEvaluationsCompletedIfDone", () => {
    it("registra quando não resta nada aberto e há ao menos uma enviada", async () => {
        expect(await recordAllEvaluationsCompletedIfDone("e1")).toBe(true);
        expect(record).toHaveBeenCalledWith(expect.objectContaining({ eventId: "e1", kind: "event-all-evaluations-completed", scope: "evaluation" }));
        expect(notify).toHaveBeenCalledWith("e1", expect.objectContaining({ subType: "all_evaluations_completed" }));
    });

    it("não registra com avaliação aberta, sem nenhuma enviada ou com o evento fora de andamento", async () => {
        state.open = 1;
        expect(await recordAllEvaluationsCompletedIfDone("e1")).toBe(false);
        Object.assign(state, { open: 0, accepting: 1 }); // vínculo aberto ainda aceitando avaliador novo
        expect(await recordAllEvaluationsCompletedIfDone("e1")).toBe(false);
        Object.assign(state, { accepting: 0, completed: 0 });
        expect(await recordAllEvaluationsCompletedIfDone("e1")).toBe(false);
        Object.assign(state, { completed: 3, event: { name: "Feira", status: "closed" } });
        expect(await recordAllEvaluationsCompletedIfDone("e1")).toBe(false);
        expect(record).not.toHaveBeenCalled();
        expect(notify).not.toHaveBeenCalled();
    });

    it("uma vez só, até algo reabrir trabalho depois do último aviso", async () => {
        state.lastDone = new Date("2026-10-30T12:00:00Z");
        expect(await recordAllEvaluationsCompletedIfDone("e1")).toBe(false);

        state.lastReopened = new Date("2026-10-30T11:00:00Z"); // reabertura ANTES do aviso: segue suprimido
        expect(await recordAllEvaluationsCompletedIfDone("e1")).toBe(false);

        state.lastReopened = new Date("2026-10-30T13:00:00Z"); // reabriu DEPOIS: vale de novo
        expect(await recordAllEvaluationsCompletedIfDone("e1")).toBe(true);
        expect(record).toHaveBeenCalledTimes(1);
    });
});
