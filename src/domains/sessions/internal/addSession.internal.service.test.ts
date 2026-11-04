import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** Criação de sessão: `expiresAt` acompanha a validade do cookie e o novo login substitui a sessão anterior do mesmo navegador. */

const mocks = vi.hoisted(() => ({ createUserSession: vi.fn(), deleteUserSession: vi.fn() }));
vi.mock("../repositories/session.repository", () => mocks);
vi.mock("geoip-lite", () => ({ default: { lookup: () => null } }));

import { addSessionInternal } from "./addSession.internal.service";

const NOW = new Date("2026-10-04T12:00:00Z");
const base = { uid: "u1", ipAddress: "1.1.1.1", userAgent: "UA", expiresIn: 3 * 60 * 60 * 1000 };

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
});
afterEach(() => vi.useRealTimers());

describe("addSessionInternal", () => {
  it("grava expiresAt = agora + expiresIn (mesma validade do cookie)", async () => {
    const sessionId = await addSessionInternal(base);

    expect(mocks.createUserSession).toHaveBeenCalledWith(
      expect.objectContaining({ uid: "u1", sessionId, expiresAt: new Date(NOW.getTime() + base.expiresIn) }),
    );
    expect(mocks.createUserSession.mock.calls[0][0]).not.toHaveProperty("isRevoked");
  });

  it("login substitui a sessão anterior do mesmo navegador, escopada pelo uid", async () => {
    await addSessionInternal({ ...base, previousSessionId: "antiga" });

    expect(mocks.deleteUserSession).toHaveBeenCalledWith("u1", "antiga");
  });

  it("repassa o cookie anterior como veio (a validação de tipo é do repository)", async () => {
    await addSessionInternal(base);

    expect(mocks.deleteUserSession).toHaveBeenCalledWith("u1", undefined);
  });
});
