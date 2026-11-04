import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Aviso do widget global de "ao vivo": só transições que mudam quem está ao vivo emitem, cada membro na própria
 * sala (um único broadcast) e falha de socket nunca derruba a operação de domínio.
 */

const state = vi.hoisted(() => ({
  emits: [] as { rooms: string[]; event: string; data: unknown }[],
  socketFails: false,
}));

vi.mock("@resources/socket", () => ({
  getSocketIO: vi.fn(() => {
    if (state.socketFails) throw new Error("Socket.IO não foi inicializado.");
    return {
      to: (rooms: string[]) => ({
        emit: (event: string, data: unknown) => state.emits.push({ rooms, event, data }),
      }),
    };
  }),
}));
vi.mock("@resources/socket/handlers/liveEvents.handler", () => ({
  liveEventsRoom: (userId: string) => `live-events_${userId}`,
}));

import { affectsLiveEvents, emitLiveEventsChanged } from "./emitLiveEventsChanged.helper";

const event = { id: "evt1", memberIds: ["u1", "u2"] };

describe("emitLiveEventsChanged", () => {
  beforeEach(() => {
    state.emits = [];
    state.socketFails = false;
    vi.spyOn(console, "error").mockImplementation(() => undefined);
  });

  it.each(["started", "completed", "cancelled", "unpublished", "archived", "unarchived", "deleted"] as const)(
    "avisa todos os membros em %s, num broadcast só",
    (subType) => {
      emitLiveEventsChanged(event, subType);
      expect(state.emits).toEqual([
        {
          rooms: ["live-events_u1", "live-events_u2"],
          event: "live-events:changed",
          data: { eventId: "evt1", subType },
        },
      ]);
    },
  );

  it.each(["published", "extended", "rescheduled"] as const)("não emite em %s (não muda quem está ao vivo)", (subType) => {
    expect(affectsLiveEvents(subType)).toBe(false);
    emitLiveEventsChanged(event, subType);
    expect(state.emits).toEqual([]);
  });

  it("evento sem membros não emite", () => {
    emitLiveEventsChanged({ id: "evt1", memberIds: [] }, "started");
    expect(state.emits).toEqual([]);
  });

  it("socket indisponível não lança", () => {
    state.socketFails = true;
    expect(() => emitLiveEventsChanged(event, "started")).not.toThrow();
  });
});
