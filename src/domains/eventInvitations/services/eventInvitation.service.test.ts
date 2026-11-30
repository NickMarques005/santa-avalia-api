import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Types } from "mongoose";

/**
 * Funil de entrada por conta própria (`registration.*`) com Mongo/filas/notificações SUBSTITUÍDOS: inscrição aberta ou
 * fechada, prazo (só data vale até o fim do dia no fuso do evento), vagas, aprovação — e o limite de vagas também na
 * hora de a organização APROVAR uma solicitação (convite da organização não passa pelo limite).
 */

const OID = (n: number) => n.toString(16).padStart(24, "0");
const EVENT_ID = OID(1);
const ORGANIZER = OID(20);
const REQUESTER = OID(30);

const mocks = vi.hoisted(() => ({
  findPendingEntryRequestByRequester: vi.fn(),
  findPendingEntryInviteByTarget: vi.fn(),
  createInvitation: vi.fn(),
  findInvitationById: vi.fn(),
  deleteInvitationById: vi.fn(),
  findEventById: vi.fn(),
  addMembersToEvent: vi.fn(),
  createEventMembership: vi.fn(),
  findUserByUid: vi.fn(),
  findUserById: vi.fn(),
  dispatchNotification: vi.fn(),
  resolveInvitationNotifications: vi.fn(),
}));

vi.mock("../repositories/eventInvitation.repository", () => ({
  findPendingEntryRequestByRequester: mocks.findPendingEntryRequestByRequester,
  findPendingEntryInviteByTarget: mocks.findPendingEntryInviteByTarget,
  createInvitation: mocks.createInvitation,
  findInvitationById: mocks.findInvitationById,
  deleteInvitationById: mocks.deleteInvitationById,
}));
vi.mock("@domains/events/repositories/eventCore.repository", () => ({ findEventById: mocks.findEventById }));
vi.mock("@domains/events/repositories/eventMembers.repository", () => ({
  addMembersToEvent: mocks.addMembersToEvent,
  createEventMembership: mocks.createEventMembership,
}));
vi.mock("@domains/users/repositories/user.repository", () => ({ findUserByUid: mocks.findUserByUid, findUserById: mocks.findUserById }));
vi.mock("@domains/notifications/services/notification.service", () => ({
  NotificationService: { dispatchNotification: mocks.dispatchNotification, resolveInvitationNotifications: mocks.resolveInvitationNotifications },
}));
vi.mock("@domains/notificationPreferences/services/notificationPreference.service", () => ({
  resolveDeliveryChannels: vi.fn(async () => ({ inApp: true, push: false, email: false })),
}));
vi.mock("@resources/queues/workers/mail/transactionalEmail/transactionalEmail.job", () => ({
  addTransactionalEmailJob: vi.fn(async () => undefined),
}));
vi.mock("@domains/activities/services/eventActivity.service", () => ({ recordEventActivity: vi.fn(async () => undefined) }));
vi.mock("@domains/activities/helpers/buildActivityActor.helper", () => ({
  buildActivityActor: vi.fn((user: { _id: unknown; name: string }) => ({ id: String(user._id), name: user.name })),
}));
vi.mock("@domains/events/helpers/emitEventMemberSocket.helper", () => ({ emitEventMemberSocket: vi.fn() }));
vi.mock("@domains/events/services/eventMainTasks.service", () => ({ checkAndNotifyMainTaskProgress: vi.fn() }));

import { acceptInvitation, createEntryRequest } from "./eventInvitation.service";

// Fuso do evento: America/Sao_Paulo (UTC-3).
const brt = (iso: string) => new Date(`${iso}-03:00`);

const eventWith = (overrides: Record<string, unknown> = {}, registration: Record<string, unknown> = {}) =>
  ({
    id: EVENT_ID,
    name: "Feira",
    status: "upcoming",
    isPublished: false,
    members: [{ uid: "uid-org", id: ORGANIZER }],
    organizers: [{ id: ORGANIZER }],
    settings: { visibility: "public", registration: { enabled: true, requireApproval: false, ...registration } },
    ...overrides,
  }) as never;

const requester = { _id: new Types.ObjectId(REQUESTER), name: "Ana" };

beforeEach(() => {
  vi.clearAllMocks();
  mocks.findUserByUid.mockResolvedValue(requester);
  mocks.findUserById.mockResolvedValue({ name: "Ana" });
  mocks.findPendingEntryRequestByRequester.mockResolvedValue(null);
  mocks.findPendingEntryInviteByTarget.mockResolvedValue(null);
  mocks.createInvitation.mockResolvedValue({ _id: new Types.ObjectId(OID(99)) });
});

afterEach(() => vi.useRealTimers());

describe("createEntryRequest — quem pode pedir para entrar", () => {
  it("evento privado não aceita solicitação", async () => {
    const event = eventWith({ settings: { visibility: "private", registration: { enabled: true } } });
    await expect(createEntryRequest(event, "uid-ana")).rejects.toThrow("não aceita solicitações");
  });

  it("quem já é membro: 409", async () => {
    const event = eventWith({ members: [{ uid: "uid-ana", id: REQUESTER }] });
    await expect(createEntryRequest(event, "uid-ana")).rejects.toThrow("já é membro");
  });

  it("inscrições desligadas, ou evento já encerrado: recusa", async () => {
    await expect(createEntryRequest(eventWith({}, { enabled: false }), "uid-ana")).rejects.toThrow("Inscrições encerradas");
    await expect(createEntryRequest(eventWith({ status: "closed" }), "uid-ana")).rejects.toThrow("Inscrições encerradas");
  });

  it("evento já publicado: vira solicitação para a organização, mesmo sem aprovação configurada", async () => {
    await createEntryRequest(eventWith({ isPublished: true }), "uid-ana");
    expect(mocks.addMembersToEvent).not.toHaveBeenCalled();
    expect(mocks.createInvitation).toHaveBeenCalledWith(expect.objectContaining({ type: "entry_request" }));
  });
});

describe("createEntryRequest — prazo e vagas", () => {
  it("prazo só com data vale até o fim do dia do prazo (fuso de Brasília)", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(brt("2026-10-20T22:30:00"));

    const result = await createEntryRequest(eventWith({}, { registrationDeadline: "2026-10-20" }), "uid-ana");

    expect(result).toEqual({ joined: true });
  });

  it("depois do dia do prazo: recusa", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(brt("2026-10-21T00:30:00"));

    await expect(createEntryRequest(eventWith({}, { registrationDeadline: "2026-10-20" }), "uid-ana")).rejects.toThrow(
      "prazo de inscrição",
    );
    expect(mocks.addMembersToEvent).not.toHaveBeenCalled();
  });

  it("lotado: 409 e ninguém entra", async () => {
    const event = eventWith({ members: [{ uid: "a" }, { uid: "b" }] }, { maxParticipants: 2 });

    await expect(createEntryRequest(event, "uid-ana")).rejects.toThrow("número máximo de participantes");
    expect(mocks.addMembersToEvent).not.toHaveBeenCalled();
  });

  it("com vaga e sem aprovação: entra direto", async () => {
    const event = eventWith({ members: [{ uid: "a" }] }, { maxParticipants: 2 });

    expect(await createEntryRequest(event, "uid-ana")).toEqual({ joined: true });
    expect(mocks.addMembersToEvent).toHaveBeenCalledWith(EVENT_ID, [requester._id]);
    expect(mocks.createInvitation).not.toHaveBeenCalled();
  });

  it("com aprovação: cria a solicitação pendente e não adiciona ninguém", async () => {
    await createEntryRequest(eventWith({}, { requireApproval: true }), "uid-ana");

    expect(mocks.createInvitation).toHaveBeenCalledWith(expect.objectContaining({ type: "entry_request" }));
    expect(mocks.addMembersToEvent).not.toHaveBeenCalled();
  });
});

describe("aprovar solicitação / aceitar convite — limite de vagas", () => {
  const organizerUser = { _id: new Types.ObjectId(ORGANIZER), name: "Org" };

  const arrange = (type: "entry_request" | "entry_invite", eventDoc: Record<string, unknown>) => {
    mocks.findInvitationById.mockResolvedValue({
      type,
      eventId: new Types.ObjectId(EVENT_ID),
      expiresAt: new Date(Date.now() + 60_000),
      requesterId: type === "entry_request" ? new Types.ObjectId(REQUESTER) : new Types.ObjectId(ORGANIZER),
      targetId: type === "entry_invite" ? new Types.ObjectId(REQUESTER) : undefined,
    });
    mocks.findEventById.mockResolvedValue({
      name: "Feira",
      organizerIds: [new Types.ObjectId(ORGANIZER)],
      memberIds: [],
      settings: { registration: { enabled: true, maxParticipants: 2 } },
      ...eventDoc,
    });
    mocks.findUserByUid.mockResolvedValue(type === "entry_request" ? organizerUser : requester);
  };

  const FULL = { memberIds: [new Types.ObjectId(OID(40)), new Types.ObjectId(OID(41))] };

  it("organização aprova solicitação com o evento já lotado: 409, e a solicitação continua pendente", async () => {
    arrange("entry_request", FULL);

    await expect(acceptInvitation(OID(50), "uid-org")).rejects.toThrow("número máximo de participantes");

    expect(mocks.deleteInvitationById).not.toHaveBeenCalled();
    expect(mocks.addMembersToEvent).not.toHaveBeenCalled();
  });

  it("organização aprova solicitação com vaga: o membro entra", async () => {
    arrange("entry_request", { memberIds: [new Types.ObjectId(OID(40))] });

    await acceptInvitation(OID(50), "uid-org");

    expect(mocks.addMembersToEvent).toHaveBeenCalledWith(EVENT_ID, [new Types.ObjectId(REQUESTER)]);
  });

  it("convite enviado pela organização não passa pelo limite (decisão explícita dela)", async () => {
    arrange("entry_invite", FULL);

    await acceptInvitation(OID(50), "uid-ana");

    expect(mocks.addMembersToEvent).toHaveBeenCalled();
  });
});
