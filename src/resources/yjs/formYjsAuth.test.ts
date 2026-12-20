import { beforeEach, describe, expect, it, vi } from "vitest";
import type { IncomingMessage } from "http";

/** Handshake do Yjs: a sessão encerrada é barrada ANTES de qualquer leitura de formulário/evento. */

const mocks = vi.hoisted(() => ({ verifySessionCookie: vi.fn(), resolveLiveSession: vi.fn(), findByIdLean: vi.fn(), findEvent: vi.fn() }));
vi.mock("@resources/firebase", () => ({ firebaseAuthService: { sessionCookies: { verifySessionCookie: mocks.verifySessionCookie } } }));
vi.mock("@domains/sessions/internal/resolveLiveSession.internal.service", () => ({ resolveLiveSession: mocks.resolveLiveSession }));
vi.mock("@domains/forms/repositories/form.repository", () => ({ FormRepository: { findByIdLean: mocks.findByIdLean } }));
vi.mock("@domains/events/models/event.model", () => ({
  AcademicEventModel: { findById: () => ({ select: () => ({ populate: () => ({ lean: () => ({ exec: mocks.findEvent }) }) }) }) },
}));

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

describe("authenticateFormYjsHandshake — permissão de editar (canManageResources + cargo)", () => {
  const event = (member: { role?: string; organizer?: boolean }, roles: Record<string, Record<string, boolean>> = {}) => ({
    memberIds: [{ _id: "m1", uid: "u1", role: member.role ?? "" }],
    organizerIds: member.organizer ? ["m1"] : [],
    settings: { roles },
  });

  beforeEach(() => {
    mocks.resolveLiveSession.mockResolvedValue({ sessionId: "s1" });
    mocks.findByIdLean.mockResolvedValue({ type: "event", eventId: "e1" });
  });

  it("organizador edita", async () => {
    mocks.findEvent.mockResolvedValue(event({ organizer: true, role: "gerente" }));
    const result = await authenticateFormYjsHandshake(request("__session=fb; __sessionId=s1"));
    expect(result).toMatchObject({ ok: true, context: { canEdit: true } });
  });

  it("papel com canManageResources edita", async () => {
    mocks.findEvent.mockResolvedValue(event({ role: "gerente" }, { gerente: { canManageResources: true } }));
    const result = await authenticateFormYjsHandshake(request("__session=fb; __sessionId=s1"));
    expect(result).toMatchObject({ ok: true, context: { canEdit: true } });
  });

  it("membro sem a permissão entra só para ver (canEdit false)", async () => {
    mocks.findEvent.mockResolvedValue(event({ role: "gerente" }, { gerente: { canManageResources: false } }));
    const result = await authenticateFormYjsHandshake(request("__session=fb; __sessionId=s1"));
    expect(result).toMatchObject({ ok: true, context: { canEdit: false } });
  });

  it("avaliador só vê, mesmo com canManageResources (preset Aberto)", async () => {
    mocks.findEvent.mockResolvedValue(event({ role: "avaliador" }, { avaliador: { canManageResources: true } }));
    const result = await authenticateFormYjsHandshake(request("__session=fb; __sessionId=s1"));
    expect(result).toMatchObject({ ok: true, context: { canEdit: false } });
  });

  it.each(["cancelled", "completed"])("evento %s: nem o organizador edita (só leitura)", async (status) => {
    mocks.findEvent.mockResolvedValue({ ...event({ organizer: true, role: "gerente" }), status });
    const result = await authenticateFormYjsHandshake(request("__session=fb; __sessionId=s1"));
    expect(result).toMatchObject({ ok: true, context: { canEdit: false } });
  });
});
