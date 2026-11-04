import { beforeEach, describe, expect, it, vi } from "vitest";
import { Types } from "mongoose";

const mocks = vi.hoisted(() => ({
  loadProfileTarget: vi.fn(),
  filterVisibleEventIds: vi.fn(),
  findEvaluationEventIds: vi.fn(),
  aggregateProfileEvaluationsByEvent: vi.fn(),
  findResponsibleDisciplines: vi.fn(),
  findRecentMemberships: vi.fn(),
  findMilestoneEvents: vi.fn(),
}));
vi.mock("./profileActivity.service", () => ({ loadProfileTarget: mocks.loadProfileTarget }));
vi.mock("../repositories/profileActivity.repository", () => ({
  filterVisibleEventIds: mocks.filterVisibleEventIds,
  findEvaluationEventIds: mocks.findEvaluationEventIds,
  aggregateProfileEvaluationsByEvent: mocks.aggregateProfileEvaluationsByEvent,
}));
vi.mock("../repositories/profileHighlights.repository", () => ({
  findResponsibleDisciplines: mocks.findResponsibleDisciplines,
  findRecentMemberships: mocks.findRecentMemberships,
  findMilestoneEvents: mocks.findMilestoneEvents,
}));

import { listProfileDisciplinesService, listProfileMilestonesService } from "./profileHighlights.service";

const USER_ID = new Types.ObjectId();
const EV1 = new Types.ObjectId();
const EV2 = new Types.ObjectId();
const baseFilter = { isPublished: true };

beforeEach(() => {
  vi.clearAllMocks();
  mocks.loadProfileTarget.mockResolvedValue({ userId: USER_ID, isOwner: false, filter: baseFilter });
});

describe("listProfileDisciplinesService", () => {
  beforeEach(() => {
    mocks.findResponsibleDisciplines.mockResolvedValue([
      { name: "Cálculo II", eventId: String(EV1) },
      { name: "cálculo ii ", eventId: String(EV2) },
      { name: "Física", eventId: String(EV1) },
      { name: "Oculta", eventId: String(new Types.ObjectId()) },
    ]);
    mocks.filterVisibleEventIds.mockResolvedValue([EV1, EV2]);
  });

  it("agrupa por nome (sem diferenciar caixa/espaços), conta eventos e ordena; descarta eventos não visíveis", async () => {
    const items = await listProfileDisciplinesService("ana", "v");
    expect(items).toEqual([
      { name: "Cálculo II", eventCount: 2 },
      { name: "Física", eventCount: 1 },
    ]);
  });

  it("visitante: exige showDisciplines != false; dono: filtro puro", async () => {
    await listProfileDisciplinesService("ana", "v");
    expect(mocks.filterVisibleEventIds.mock.calls[0][1]).toEqual({
      ...baseFilter,
      "settings.display.showDisciplines": { $ne: false },
    });

    mocks.loadProfileTarget.mockResolvedValue({ userId: USER_ID, isOwner: true, filter: baseFilter });
    await listProfileDisciplinesService("ana", "u1");
    expect(mocks.filterVisibleEventIds.mock.calls[1][1]).toEqual(baseFilter);
  });

  it("sem disciplinas: lista vazia sem consultar visibilidade", async () => {
    mocks.findResponsibleDisciplines.mockResolvedValue([]);
    expect(await listProfileDisciplinesService("ana", "v")).toEqual([]);
    expect(mocks.filterVisibleEventIds).not.toHaveBeenCalled();
  });
});

describe("listProfileMilestonesService", () => {
  beforeEach(() => {
    mocks.findRecentMemberships.mockResolvedValue([
      { eventId: EV1, joinedAt: new Date("2026-05-01T10:00:00Z") },
      { eventId: EV2, joinedAt: new Date("2026-03-01T10:00:00Z") },
    ]);
    mocks.findEvaluationEventIds.mockResolvedValue([EV1]);
    mocks.filterVisibleEventIds.mockResolvedValue([EV1, EV2]);
    mocks.findMilestoneEvents.mockResolvedValue([
      { _id: EV1, slug: "feira-1", name: "Feira", isMember: true, isOrganizer: false },
      { _id: EV2, slug: "sem-2", name: "Semana", isMember: true, isOrganizer: true },
    ]);
    mocks.aggregateProfileEvaluationsByEvent.mockResolvedValue(
      new Map([[String(EV1), { assigned: 5, completed: 3, averageScore: 8, lastCompletedAt: new Date("2026-06-10T10:00:00Z") }]]),
    );
  });

  it("mistura entradas e avaliações, do mais novo ao mais antigo, sem nota nem projeto", async () => {
    const items = await listProfileMilestonesService("ana", "v");
    expect(items.map((i) => i.id)).toEqual([`evaluated:${EV1}`, `joined:${EV1}`, `joined:${EV2}`]);
    expect(items[0]).toEqual({
      id: `evaluated:${EV1}`, type: "evaluated", at: "2026-06-10T10:00:00.000Z",
      event: { id: String(EV1), slug: "feira-1", name: "Feira" }, count: 3,
    });
    expect(items[2]).toMatchObject({ type: "joined", role: "organizer" });
    expect(JSON.stringify(items)).not.toContain("averageScore");
  });

  it("evento cancelado fica fora (filtro de visibilidade recebe a exclusão)", async () => {
    await listProfileMilestonesService("ana", "v");
    expect(mocks.filterVisibleEventIds.mock.calls[0][1]).toEqual({
      $and: [baseFilter, { status: { $ne: "cancelled" } }],
    });
  });

  it("quem saiu do evento não gera marco de entrada; avaliação 0 concluída não gera marco", async () => {
    mocks.findMilestoneEvents.mockResolvedValue([
      { _id: EV1, slug: "feira-1", name: "Feira", isMember: false, isOrganizer: false },
      { _id: EV2, slug: "sem-2", name: "Semana", isMember: true, isOrganizer: false },
    ]);
    mocks.aggregateProfileEvaluationsByEvent.mockResolvedValue(
      new Map([[String(EV1), { assigned: 2, completed: 0, averageScore: null, lastCompletedAt: null }]]),
    );
    const items = await listProfileMilestonesService("ana", "v");
    expect(items.map((i) => i.id)).toEqual([`joined:${EV2}`]);
  });

  it("sem candidatos: vazio, sem consultar visibilidade", async () => {
    mocks.findRecentMemberships.mockResolvedValue([]);
    mocks.findEvaluationEventIds.mockResolvedValue([]);
    expect(await listProfileMilestonesService("ana", "v")).toEqual([]);
    expect(mocks.filterVisibleEventIds).not.toHaveBeenCalled();
  });
});
