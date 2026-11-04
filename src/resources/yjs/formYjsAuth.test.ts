import { beforeEach, describe, expect, it, vi } from "vitest";
import type { IncomingMessage } from "http";

/** Handshake do Yjs: a sessão encerrada é barrada ANTES de qualquer leitura de formulário/evento. */

const mocks = vi.hoisted(() => ({ verifySessionCookie: vi.fn(), resolveLiveSession: vi.fn(), findByIdLean: vi.fn() }));
vi.mock("@resources/firebase", () => ({ firebaseAuthService: { sessionCookies: { verifySessionCookie: mocks.verifySessionCookie } } }));
vi.mock("@domains/sessions/internal/resolveLiveSession.internal.service", () => ({ resolveLiveSession: mocks.resolveLiveSession }));
vi.mock("@domains/forms/repositories/form.repository", () => ({ FormRepository: { findByIdLean: mocks.findByIdLean } }));
vi.mock("@domains/events/models/event.model", () => ({ AcademicEventModel: {} }));

import { authenticateFormYjsHandshake } from "./formYjsAuth";

const request = (cookie?: string) => ({ url: "/yjs/forms/f1", headers: { cookie } }) as unknown as IncomingMessage;

beforeEach(() => {
  vi.clearAllMocks();
  mocks.verifySessionCookie.mockResolvedValue({ uid: "u1" });
});

describe("authenticateFormYjsHandshake — sessão no banco", () => {
  it("sessão encerrada → 401 sem tocar no formulário", async () => {
    mocks.resolveLiveSession.mockResolvedValue(null);

    const result = await authenticateFormYjsHandshake(request("__session=fb; __sessionId=s1"));

    expect(mocks.resolveLiveSession).toHaveBeenCalledWith("s1", "u1");
    expect(result).toEqual({ ok: false, status: 401, reason: "Sessão encerrada." });
    expect(mocks.findByIdLean).not.toHaveBeenCalled();
  });

  it("sessão viva → segue para a checagem do formulário", async () => {
    mocks.resolveLiveSession.mockResolvedValue({ sessionId: "s1" });
    mocks.findByIdLean.mockResolvedValue(null);

    const result = await authenticateFormYjsHandshake(request("__session=fb; __sessionId=s1"));

    expect(mocks.findByIdLean).toHaveBeenCalledWith("f1");
    expect(result).toMatchObject({ ok: false, status: 404 });
  });
});
