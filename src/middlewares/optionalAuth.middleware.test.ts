import { beforeEach, describe, expect, it, vi } from "vitest";
import type { NextFunction, Request, Response } from "express";

/** Rota pública com login opcional: sessão encerrada no banco vira visitante anônimo e o cookie é limpo com as MESMAS opções com que foi criado. */

const mocks = vi.hoisted(() => ({ verifySessionCookie: vi.fn(), resolveLiveSession: vi.fn(), BASE: { tag: "BASE_COOKIE_OPTIONS" } }));
const { BASE } = mocks;

vi.mock("../resources/firebase", () => ({ firebaseAuthService: { sessionCookies: { verifySessionCookie: mocks.verifySessionCookie } } }));
vi.mock("@domains/sessions/internal/resolveLiveSession.internal.service", () => ({ resolveLiveSession: mocks.resolveLiveSession }));
vi.mock("@domains/auth/constants/session.constant", () => ({ BASE_COOKIE_OPTIONS: mocks.BASE }));

import { optionalAuthMiddleware } from "./optionalAuth.middleware";

const run = async (cookies: Record<string, string>) => {
  const req = { cookies } as unknown as Request;
  const res = { clearCookie: vi.fn() } as unknown as Response;
  const next = vi.fn() as unknown as NextFunction;
  optionalAuthMiddleware(req, res, next);
  await new Promise((resolve) => setImmediate(resolve)); // asyncHandler não devolve a promise
  return { req, res, next };
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "warn").mockImplementation(() => {});
  mocks.verifySessionCookie.mockResolvedValue({ uid: "u1" });
});

describe("optionalAuthMiddleware", () => {
  it("sem cookie → segue anônimo, sem consultar nada", async () => {
    const { req, next } = await run({});

    expect(next).toHaveBeenCalledOnce();
    expect(req.user).toBeUndefined();
    expect(mocks.verifySessionCookie).not.toHaveBeenCalled();
  });

  it("cookie válido + sessão viva → req.user preenchido", async () => {
    mocks.resolveLiveSession.mockResolvedValue({ sessionId: "s1" });

    const { req, next } = await run({ __session: "fb", __sessionId: "s1" });

    expect(mocks.resolveLiveSession).toHaveBeenCalledWith("s1", "u1");
    expect(req.user).toMatchObject({ uid: "u1" });
    expect(next).toHaveBeenCalledOnce();
  });

  it("cookie do Firebase válido mas sessão encerrada → anônimo e limpa os dois cookies com as opções originais", async () => {
    mocks.resolveLiveSession.mockResolvedValue(null);

    const { req, res, next } = await run({ __session: "fb", __sessionId: "s1" });

    expect(req.user).toBeUndefined();
    expect(res.clearCookie).toHaveBeenCalledWith("__session", BASE);
    expect(res.clearCookie).toHaveBeenCalledWith("__sessionId", BASE);
    expect(next).toHaveBeenCalledOnce();
  });

  it("cookie do Firebase inválido → anônimo e limpa os cookies", async () => {
    mocks.verifySessionCookie.mockRejectedValue(new Error("expirado"));

    const { req, res, next } = await run({ __session: "fb" });

    expect(req.user).toBeUndefined();
    expect(mocks.resolveLiveSession).not.toHaveBeenCalled();
    expect(res.clearCookie).toHaveBeenCalledWith("__session", BASE);
    expect(next).toHaveBeenCalledOnce();
  });
});
