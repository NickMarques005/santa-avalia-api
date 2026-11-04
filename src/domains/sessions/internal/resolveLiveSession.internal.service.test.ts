import { beforeEach, describe, expect, it, vi } from "vitest";

/** `lastAccess` só é renovado a cada 5 min (no máx. 1 escrita por sessão) e uma falha ao renovar nunca derruba a requisição. */

const mocks = vi.hoisted(() => ({ findLiveSession: vi.fn(), updateSessionLastAccess: vi.fn() }));
vi.mock("../repositories/session.repository", () => mocks);

import { resolveLiveSession } from "./resolveLiveSession.internal.service";

const MIN = 60 * 1000;
const accessedAgo = (ms: number) => ({ sessionId: "s1", lastAccess: new Date(Date.now() - ms) });

beforeEach(() => {
  vi.clearAllMocks();
  mocks.updateSessionLastAccess.mockResolvedValue(undefined);
});

describe("resolveLiveSession", () => {
  it("sessão inexistente/expirada → null, sem escrita", async () => {
    mocks.findLiveSession.mockResolvedValue(null);

    expect(await resolveLiveSession("s1", "u1")).toBeNull();
    expect(mocks.updateSessionLastAccess).not.toHaveBeenCalled();
  });

  it("acesso recente (< 5 min) → não escreve", async () => {
    mocks.findLiveSession.mockResolvedValue(accessedAgo(1 * MIN));

    await resolveLiveSession("s1", "u1");

    expect(mocks.updateSessionLastAccess).not.toHaveBeenCalled();
  });

  it("acesso antigo (> 5 min) → renova lastAccess uma única vez", async () => {
    mocks.findLiveSession.mockResolvedValue(accessedAgo(6 * MIN));

    const session = await resolveLiveSession("s1", "u1");

    expect(mocks.updateSessionLastAccess).toHaveBeenCalledTimes(1);
    expect(mocks.updateSessionLastAccess).toHaveBeenCalledWith("s1");
    expect(session?.sessionId).toBe("s1");
  });

  it("falha ao renovar não derruba a requisição", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.findLiveSession.mockResolvedValue(accessedAgo(6 * MIN));
    mocks.updateSessionLastAccess.mockRejectedValue(new Error("mongo fora"));

    await expect(resolveLiveSession("s1", "u1")).resolves.toMatchObject({ sessionId: "s1" });
    await Promise.resolve(); // deixa o .catch do touch rodar
    expect(log).toHaveBeenCalled();
    log.mockRestore();
  });
});
