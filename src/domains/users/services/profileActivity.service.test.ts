import { beforeEach, describe, expect, it, vi } from "vitest";
import { Types } from "mongoose";

const mocks = vi.hoisted(() => ({
  findUserByUsernameLean: vi.fn(),
  resolveProfileAccess: vi.fn(),
  aggregateProfileEventCounts: vi.fn(),
  findEvaluationEventIds: vi.fn(),
  filterVisibleEventIds: vi.fn(),
  aggregateProfileEvaluationStats: vi.fn(),
  aggregateProfileEvaluationsByEvent: vi.fn(),
  countPublicProjectsByEventIds: vi.fn(),
  countPersistedReportsByUser: vi.fn(),
  countProfileEvents: vi.fn(),
  findProfileEventsPage: vi.fn(),
  findJoinedAtByEvent: vi.fn(),
}));
vi.mock("@domains/users/repositories/user.repository", () => ({ findUserByUsernameLean: mocks.findUserByUsernameLean }));
vi.mock("../helpers/profileAccess.helper", () => ({ resolveProfileAccess: mocks.resolveProfileAccess }));
vi.mock("@domains/public/repositories/publicProject.repository", () => ({
  countPublicProjectsByEventIds: mocks.countPublicProjectsByEventIds,
}));
vi.mock("../repositories/profileActivity.repository", () => ({
  aggregateProfileEventCounts: mocks.aggregateProfileEventCounts,
  findEvaluationEventIds: mocks.findEvaluationEventIds,
  filterVisibleEventIds: mocks.filterVisibleEventIds,
  aggregateProfileEvaluationStats: mocks.aggregateProfileEvaluationStats,
  aggregateProfileEvaluationsByEvent: mocks.aggregateProfileEvaluationsByEvent,
  countPersistedReportsByUser: mocks.countPersistedReportsByUser,
  countProfileEvents: mocks.countProfileEvents,
  findProfileEventsPage: mocks.findProfileEventsPage,
  findJoinedAtByEvent: mocks.findJoinedAtByEvent,
}));

import { buildProfileEventFilter, getProfileStatsService, listProfileEventsService } from "./profileActivity.service";

const USER_ID = new Types.ObjectId();
const EVENT_ID = new Types.ObjectId();

beforeEach(() => {
  vi.clearAllMocks();
  mocks.findUserByUsernameLean.mockResolvedValue({ id: String(USER_ID), uid: "u1", isDeleted: false });
  mocks.resolveProfileAccess.mockResolvedValue({ level: "full", isOwner: false });
  mocks.aggregateProfileEventCounts.mockResolvedValue({ total: 3, ongoing: 1, finished: 2, organized: 1 });
  mocks.findEvaluationEventIds.mockResolvedValue([EVENT_ID]);
  mocks.filterVisibleEventIds.mockResolvedValue([EVENT_ID]);
  mocks.aggregateProfileEvaluationStats.mockResolvedValue({ assigned: 6, completed: 5, projects: 4, events: 2, averageScore: 8.2 });
  mocks.aggregateProfileEvaluationsByEvent.mockResolvedValue(new Map());
  mocks.countPublicProjectsByEventIds.mockResolvedValue(new Map());
  mocks.countPersistedReportsByUser.mockResolvedValue(7);
});

describe("buildProfileEventFilter", () => {
  it("visitante anônimo: só visibilidade public, publicado, e sem eventos que escondem membros", () => {
    const filter = buildProfileEventFilter({ isOwner: false, authenticated: false });
    expect(filter["settings.visibility"]).toEqual({ $in: ["public"] });
    expect(filter.isPublished).toBe(true);
    expect(filter["settings.display.showMembers"]).toEqual({ $ne: false });
  });

  it("visitante logado: enxerga também internal", () => {
    const filter = buildProfileEventFilter({ isOwner: false, authenticated: true });
    expect(filter["settings.visibility"]).toEqual({ $in: ["public", "internal"] });
  });

  it("dono: sem filtro de visibilidade nem de showMembers, mas nunca rascunho/arquivado/apagado (cancelado entra)", () => {
    const filter = buildProfileEventFilter({ isOwner: true, authenticated: true });
    expect(filter["settings.visibility"]).toBeUndefined();
    expect(filter["settings.display.showMembers"]).toBeUndefined();
    expect(filter.isDeleted).toEqual({ $ne: true });
    expect(filter.isArchived).toEqual({ $ne: true });
    expect(filter.status).toEqual({ $in: ["upcoming", "in_progress", "closed", "completed", "cancelled"] });
  });
});

describe("getProfileStatsService", () => {
  it("perfil privado para o visitante: 403 PROFILE_PRIVATE e nenhuma consulta de dados", async () => {
    mocks.resolveProfileAccess.mockResolvedValue({ level: "restricted", isOwner: false });
    await expect(getProfileStatsService("ana", "x")).rejects.toMatchObject({ statusCode: 403, code: "PROFILE_PRIVATE" });
    expect(mocks.aggregateProfileEventCounts).not.toHaveBeenCalled();
  });

  it("usuário inexistente ou apagado: 404", async () => {
    mocks.findUserByUsernameLean.mockResolvedValue({ id: "x", isDeleted: true });
    await expect(getProfileStatsService("ana", undefined)).rejects.toMatchObject({ statusCode: 404 });
  });

  it("visitante: números só dos eventos visíveis, sem a nota média e relatórios = null", async () => {
    const stats = await getProfileStatsService("ana", "viewer");
    expect(stats).toEqual({
      events: { total: 3, ongoing: 1, finished: 2, organized: 1 },
      evaluations: { assigned: 6, completed: 5, projects: 4, events: 2, averageScore: null },
      reports: null,
      isOwner: false,
    });
    expect(mocks.countPersistedReportsByUser).not.toHaveBeenCalled();
    expect(mocks.aggregateProfileEvaluationStats).toHaveBeenCalledWith(USER_ID, [EVENT_ID]);
  });

  it("avaliações de evento cancelado ficam fora das designadas", async () => {
    await getProfileStatsService("ana", "viewer");
    const [, evalFilter] = mocks.filterVisibleEventIds.mock.calls[0];
    expect(evalFilter.$and).toContainEqual({ status: { $ne: "cancelled" } });
  });

  it("dono: inclui relatórios salvos", async () => {
    mocks.resolveProfileAccess.mockResolvedValue({ level: "full", isOwner: true });
    const stats = await getProfileStatsService("ana", "u1");
    expect(stats.reports).toEqual({ saved: 7 });
    expect(stats.evaluations.averageScore).toBe(8.2);
    expect(stats.isOwner).toBe(true);
  });
});

describe("listProfileEventsService", () => {
  const row = {
    _id: EVENT_ID, slug: "feira-1a2b", name: "Feira", image: { url: "http://i" }, status: "closed",
    effectiveStartAt: new Date("2026-05-01T12:00:00Z"), effectiveEndAt: new Date("2026-05-02T12:00:00Z"),
    memberCount: 9, isOrganizer: true, visibility: "private", location: { name: "Campus" },
  };

  beforeEach(() => {
    mocks.countProfileEvents.mockResolvedValue(25);
    mocks.findProfileEventsPage.mockResolvedValue([row]);
    mocks.findJoinedAtByEvent.mockResolvedValue(new Map([[String(EVENT_ID), new Date("2026-04-01T00:00:00Z")]]));
  });

  it("paginação: skip pelo page, sem filtro de escopo", async () => {
    await listProfileEventsService("ana", "v", { page: 3, limit: 12 });
    expect(mocks.findProfileEventsPage).toHaveBeenLastCalledWith(expect.objectContaining({ skip: 24, limit: 12 }));
  });

  it("visitante: mapeia papel/entrada, esconde visibility, closed vira completed", async () => {
    const page = await listProfileEventsService("ana", "v", { page: 1, limit: 12 });
    expect(page).toMatchObject({ total: 25, page: 1, limit: 12, totalPages: 3 });
    expect(page.items[0]).toEqual({
      id: String(EVENT_ID), slug: "feira-1a2b", name: "Feira", imageUrl: "http://i", status: "completed",
      startDate: "2026-05-01T12:00:00.000Z", endDate: "2026-05-02T12:00:00.000Z", locationName: "Campus",
      memberCount: 9, roleInEvent: "organizer", joinedAt: "2026-04-01T00:00:00.000Z",
      projectCount: 0, evaluation: null,
    });
    expect(page.items[0]).not.toHaveProperty("visibility");
  });

  it("dono: recebe visibility; membro sem auditoria tem joinedAt null", async () => {
    mocks.resolveProfileAccess.mockResolvedValue({ level: "full", isOwner: true });
    mocks.findProfileEventsPage.mockResolvedValue([{ ...row, isOrganizer: false }]);
    mocks.findJoinedAtByEvent.mockResolvedValue(new Map());
    const page = await listProfileEventsService("ana", "u1", { page: 1, limit: 12 });
    expect(page.items[0]).toMatchObject({ visibility: "private", roleInEvent: "member", joinedAt: null });
  });

  it("progresso da pessoa: nota média só para o dono; projetos escondidos viram 0 para visitante", async () => {
    mocks.aggregateProfileEvaluationsByEvent.mockResolvedValue(
      new Map([[String(EVENT_ID), { assigned: 5, completed: 2, averageScore: 8.2 }]]),
    );
    mocks.countPublicProjectsByEventIds.mockResolvedValue(new Map([[String(EVENT_ID), 48]]));

    const visitor = await listProfileEventsService("ana", "v", { page: 1, limit: 12 });
    expect(visitor.items[0]).toMatchObject({ projectCount: 48, evaluation: { assigned: 5, completed: 2, averageScore: null } });

    mocks.findProfileEventsPage.mockResolvedValue([{ ...row, showProjects: false }]);
    const hidden = await listProfileEventsService("ana", "v", { page: 1, limit: 12 });
    expect(hidden.items[0].projectCount).toBe(0);

    mocks.findProfileEventsPage.mockResolvedValue([row]);
    mocks.resolveProfileAccess.mockResolvedValue({ level: "full", isOwner: true });
    const owner = await listProfileEventsService("ana", "u1", { page: 1, limit: 12 });
    expect(owner.items[0]).toMatchObject({ projectCount: 48, evaluation: { averageScore: 8.2 } });
  });

  it("perfil privado: 403 sem consultar eventos", async () => {
    mocks.resolveProfileAccess.mockResolvedValue({ level: "restricted", isOwner: false });
    await expect(
      listProfileEventsService("ana", undefined, { page: 1, limit: 12 }),
    ).rejects.toMatchObject({ code: "PROFILE_PRIVATE" });
    expect(mocks.findProfileEventsPage).not.toHaveBeenCalled();
  });
});
