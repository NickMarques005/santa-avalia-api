import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ deleteUserSession: vi.fn(), deleteAllOtherSessions: vi.fn(), findActiveUserSessionsByUid: vi.fn() }));
vi.mock("../repositories/session.repository", () => mocks);

import { sessionService } from "./session.service";

beforeEach(() => vi.clearAllMocks());

describe("revokeSession", () => {
  it("encerra uma sessão de outro dispositivo, escopada pelo uid", async () => {
    await sessionService.revokeSession("u1", "s2", "s1");
    expect(mocks.deleteUserSession).toHaveBeenCalledWith("u1", "s2");
  });

  it("recusa encerrar a sessão atual (403) sem tocar no banco", async () => {
    await expect(sessionService.revokeSession("u1", "s1", "s1")).rejects.toMatchObject({ statusCode: 403 });
    expect(mocks.deleteUserSession).not.toHaveBeenCalled();
  });
});

describe("getUserSessions", () => {
  const stored = {
    _id: "id1",
    uid: "u1",
    sessionId: "s1",
    ipAddress: "::ffff:10.0.0.5",
    userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
    lastAccess: new Date("2026-10-04T10:00:00Z"),
    expiresAt: new Date("2026-10-09T10:00:00Z"),
  };

  it("entrega navegador/SO estruturados, expiresAt, isCurrent e não inventa localização", async () => {
    mocks.findActiveUserSessionsByUid.mockResolvedValue([stored, { ...stored, _id: "id2", sessionId: "s2", userAgent: "" }]);

    const [current, other] = await sessionService.getUserSessions("u1", "s1");

    expect(current).toMatchObject({ isCurrent: true, browser: "Chrome", os: "Windows", deviceType: "desktop", expiresAt: stored.expiresAt });
    expect(current.deviceLocation).toBeUndefined();
    expect(other).toMatchObject({ isCurrent: false, deviceType: "unknown" });
  });
});
