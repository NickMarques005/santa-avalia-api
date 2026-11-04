import { beforeEach, describe, expect, it, vi } from "vitest";
import type { NextFunction, Request, Response } from "express";

/** "Encerrar sessão" só derruba o dispositivo se a sessão precisar estar viva no banco: cookie do Firebase válido, mas sessão apagada → 401 SESSION_EXPIRED. */

const mocks = vi.hoisted(() => ({
  verifySessionCookie: vi.fn(),
  getUserRoleByUid: vi.fn(),
  resolveLiveSession: vi.fn(),
  handleError: vi.fn(),
}));

vi.mock("../resources/firebase", () => ({
  firebaseAuthService: { sessionCookies: { verifySessionCookie: mocks.verifySessionCookie, revokeRefreshTokens: vi.fn() } },
}));
vi.mock("@domains/users/services/userRole.service", () => ({ getUserRoleByUid: mocks.getUserRoleByUid }));
vi.mock("@domains/sessions/internal/resolveLiveSession.internal.service", () => ({ resolveLiveSession: mocks.resolveLiveSession }));
vi.mock("@domains/auth/constants/session.constant", () => ({ BASE_COOKIE_OPTIONS: {} }));
vi.mock("../utils/handlers/response/responseHandler", () => ({ handleError: mocks.handleError }));

import { isAuthenticatedMiddleware } from "./authenticateUser.middleware";

const run = async (cookies: Record<string, string>) => {
  const req = { cookies } as unknown as Request;
  const res = { clearCookie: vi.fn() } as unknown as Response;
  const next = vi.fn() as unknown as NextFunction;
  isAuthenticatedMiddleware(req, res, next);
  await new Promise((resolve) => setImmediate(resolve)); // asyncHandler não devolve a promise: espera as microtasks do middleware
  return { req, res, next };
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.verifySessionCookie.mockResolvedValue({ uid: "u1", email: "a@b.c" });
  mocks.getUserRoleByUid.mockResolvedValue({ role: "evaluator", status: "active" });
});

describe("isAuthenticatedMiddleware — sessão no banco", () => {
  it("sessão encerrada/expirada → 401 SESSION_EXPIRED e limpa os cookies", async () => {
    mocks.resolveLiveSession.mockResolvedValue(null);

    const { res, next } = await run({ __session: "fb", __sessionId: "s1" });

    expect(mocks.handleError).toHaveBeenCalledWith(expect.objectContaining({ status: 401, code: "SESSION_EXPIRED" }));
    expect(res.clearCookie).toHaveBeenCalledWith("__session", expect.anything());
    expect(res.clearCookie).toHaveBeenCalledWith("__sessionId", expect.anything());
    expect(next).not.toHaveBeenCalled();
  });

  it("sem cookie __sessionId → repassa undefined e rejeita (a checagem de tipo está no repository)", async () => {
    mocks.resolveLiveSession.mockResolvedValue(null);

    await run({ __session: "fb" });

    expect(mocks.resolveLiveSession).toHaveBeenCalledWith(undefined, "u1");
    expect(mocks.handleError).toHaveBeenCalledWith(expect.objectContaining({ code: "SESSION_EXPIRED" }));
  });

  it("sessão viva → anexa req.currentSession/req.user e segue", async () => {
    const session = { sessionId: "s1", uid: "u1" };
    mocks.resolveLiveSession.mockResolvedValue(session);

    const { req, next } = await run({ __session: "fb", __sessionId: "s1" });

    expect(mocks.resolveLiveSession).toHaveBeenCalledWith("s1", "u1");
    expect(req.currentSession).toBe(session);
    expect(req.user).toMatchObject({ uid: "u1", role: "evaluator" });
    expect(next).toHaveBeenCalledOnce();
    expect(mocks.handleError).not.toHaveBeenCalled();
  });
});
