import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Socket } from "socket.io";

/** Handshake do socket: dispositivo com sessão encerrada não consegue (re)conectar, mesmo com o cookie do Firebase ainda válido. */

const mocks = vi.hoisted(() => ({ verifySessionCookie: vi.fn(), resolveLiveSession: vi.fn() }));
vi.mock("@resources/firebase", () => ({ firebaseAuthService: { sessionCookies: { verifySessionCookie: mocks.verifySessionCookie } } }));
vi.mock("@domains/sessions/internal/resolveLiveSession.internal.service", () => ({ resolveLiveSession: mocks.resolveLiveSession }));

import { socketAuthMiddleware } from "./auth";

const makeSocket = (cookie?: string) => ({ handshake: { headers: { cookie } }, data: {} }) as unknown as Socket;

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  mocks.verifySessionCookie.mockResolvedValue({ uid: "u1" });
});

describe("socketAuthMiddleware", () => {
  it("sem cookie de sessão → erro", async () => {
    const next = vi.fn();
    await socketAuthMiddleware(makeSocket(), next);
    expect(next).toHaveBeenCalledWith(expect.any(Error));
  });

  it("sessão encerrada → recusa e não preenche socket.data.user", async () => {
    mocks.resolveLiveSession.mockResolvedValue(null);
    const socket = makeSocket("__session=fb; __sessionId=s1");
    const next = vi.fn();

    await socketAuthMiddleware(socket, next);

    expect(mocks.resolveLiveSession).toHaveBeenCalledWith("s1", "u1");
    expect(next).toHaveBeenCalledWith(expect.objectContaining({ message: "Sessão encerrada." }));
    expect(socket.data.user).toBeUndefined();
  });

  it("sessão viva → autentica e guarda o usuário no socket", async () => {
    mocks.resolveLiveSession.mockResolvedValue({ sessionId: "s1" });
    const socket = makeSocket("__session=fb; __sessionId=s1");
    const next = vi.fn();

    await socketAuthMiddleware(socket, next);

    expect(next).toHaveBeenCalledWith();
    expect(socket.data.user).toMatchObject({ uid: "u1" });
  });
});
