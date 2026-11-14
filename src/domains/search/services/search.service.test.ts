import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  resolveUser: vi.fn(),
  events: vi.fn(),
  memberEventIds: vi.fn(),
  eventNames: vi.fn(),
  projects: vi.fn(),
  forms: vi.fn(),
  reports: vi.fn(),
  eventWithMembers: vi.fn(),
  evaluationsForSearch: vi.fn(),
}));
vi.mock("@domains/evaluations/repositories/evaluations.repository", () => ({
  EvaluationsRepository: { findForSearch: mocks.evaluationsForSearch },
}));
vi.mock("@domains/events/helpers/loadEventWithMembers.helper", () => ({ getEventWithMembers: mocks.eventWithMembers }));
vi.mock("@utils/helpers/user/resolveUserObjectId.helper", () => ({ resolveUserObjectId: mocks.resolveUser }));
vi.mock("@domains/events/repositories/eventListing.repository", () => ({
  findEventsByUserIdentifiersPaginated: mocks.events,
}));
vi.mock("@domains/events/repositories/eventMembers.repository", () => ({ findEventIdsForMember: mocks.memberEventIds }));
vi.mock("@domains/events/repositories/eventCore.repository", () => ({ findEventNamesByIds: mocks.eventNames }));
vi.mock("@domains/projects/repositories/project.repository", () => ({ ProjectRepository: { findPaged: mocks.projects } }));
vi.mock("@domains/forms/services/form.services", () => ({ listFormsService: mocks.forms }));
vi.mock("@domains/reports/services/reportStatus.service", () => ({ listReportsService: mocks.reports }));

import { searchService } from "./search.service";
import { SEARCH_TYPES } from "../dtos/search.dto";

const ALL = [...SEARCH_TYPES];
const OID = "64b000000000000000000001";

describe("searchService", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.resolveUser.mockResolvedValue(OID);
    mocks.memberEventIds.mockResolvedValue(["ev1"]);
    mocks.eventNames.mockResolvedValue(new Map([["ev1", "Feira"]]));
    mocks.events.mockResolvedValue({ events: [{ _id: "ev1", name: "Feira", image: { url: "img" }, status: "draft" }] });
    mocks.projects.mockResolvedValue({ items: [{ _id: "p1", name: "Robô", avatar: null, eventId: "ev1" }] });
    mocks.forms.mockResolvedValue({ items: [{ id: "f1", title: "Ficha", status: "published", type: "single", ownerId: OID }] });
    mocks.eventWithMembers.mockResolvedValue(null);
    mocks.evaluationsForSearch.mockResolvedValue([]);
    mocks.reports.mockResolvedValue({ items: [{ id: "r1", title: "Notas", format: "pdf" }] });
  });

  it("com menos de 2 caracteres devolve grupos vazios sem consultar", async () => {
    const result = await searchService("uid", { q: "a", types: ALL, limit: 5 });
    expect(result).toEqual({ events: [], projects: [], forms: [], reports: [], evaluations: [] });
    expect(mocks.resolveUser).not.toHaveBeenCalled();
  });

  it("junta os grupos com o recorte de acesso de cada um", async () => {
    const result = await searchService("uid", { q: "fe", types: ALL, limit: 3 });

    expect(result.events).toEqual([{ id: "ev1", name: "Feira", imageUrl: "img", status: "draft" }]);
    expect(result.projects).toEqual([
      { id: "p1", name: "Robô", avatarUrl: null, eventId: "ev1", eventName: "Feira" },
    ]);
    expect(result.forms).toEqual([{ id: "f1", title: "Ficha", status: "published", eventId: null, canEdit: true }]);
    expect(result.reports).toEqual([{ id: "r1", title: "Notas", format: "pdf" }]);

    expect(mocks.projects).toHaveBeenCalledWith(expect.objectContaining({ eventIds: ["ev1"], search: "fe", limit: 3 }));
    expect(mocks.forms).toHaveBeenCalledWith(
      expect.objectContaining({ ownerIdOrEventIds: { ownerId: OID, eventIds: ["ev1"] }, search: "fe", limit: 3 }),
    );
    expect(mocks.reports).toHaveBeenCalledWith(expect.objectContaining({ requesterUid: "uid", search: "fe", limit: 3 }));
  });

  it("form de evento só é editável com canManageResources no evento", async () => {
    mocks.forms.mockResolvedValue({
      items: [
        { id: "f1", title: "A", status: "draft", type: "event", eventId: "ev1" },
        { id: "f2", title: "B", status: "draft", type: "event", eventId: "ev2" },
      ],
    });
    const member = (role: string) => ({ members: [{ uid: "uid", role }], settings: { roles: { gestor: { canManageResources: true } } } });
    mocks.eventWithMembers.mockImplementation(async (id: string) => member(id === "ev1" ? "gestor" : "avaliador"));

    const { forms } = await searchService("uid", { q: "fe", types: ["forms"], limit: 5 });

    expect(forms.map((f) => [f.id, f.eventId, f.canEdit])).toEqual([
      ["f1", "ev1", true],
      ["f2", "ev2", false],
    ]);
  });

  it("avaliações: busca pelo projeto, com gestão checada só nos eventos dos projetos que bateram", async () => {
    mocks.memberEventIds.mockResolvedValue(["ev1", "ev2", "ev3"]);
    mocks.projects.mockResolvedValue({
      items: [
        { _id: "p1", name: "Robô", eventId: "ev1" },
        { _id: "p2", name: "Robótica", eventId: "ev2" },
      ],
    });
    const member = (role: string) => ({ members: [{ uid: "uid", role }], settings: { roles: { gestor: { canManageEvaluations: true } } } });
    mocks.eventWithMembers.mockImplementation(async (id: string) => member(id === "ev2" ? "gestor" : "avaliador"));
    mocks.eventNames.mockResolvedValue(new Map([["ev1", "Feira"], ["ev2", "Mostra"]]));
    mocks.evaluationsForSearch.mockResolvedValue([
      { _id: "a1", projectId: "p1", eventId: "ev1", evaluatorId: OID },
      { _id: "a2", projectId: "p2", eventId: "ev2", evaluatorId: "64b000000000000000000009" },
    ]);

    const { evaluations } = await searchService("uid", { q: "rob", types: ["evaluations"], limit: 5 });

    expect(mocks.eventWithMembers).toHaveBeenCalledTimes(2);
    expect(mocks.evaluationsForSearch).toHaveBeenCalledWith({
      projectIds: ["p1", "p2"],
      evaluatorId: OID,
      managedEventIds: ["ev2"],
      limit: 5,
    });
    expect(evaluations).toEqual([
      { id: "a1", projectName: "Robô", eventName: "Feira", isMine: true },
      { id: "a2", projectName: "Robótica", eventName: "Mostra", isMine: false },
    ]);
  });

  it("só consulta os grupos pedidos e não busca projetos sem eventos", async () => {
    mocks.memberEventIds.mockResolvedValue([]);
    const result = await searchService("uid", { q: "fe", types: ["projects", "reports"], limit: 5 });

    expect(result.events).toEqual([]);
    expect(result.projects).toEqual([]);
    expect(mocks.events).not.toHaveBeenCalled();
    expect(mocks.projects).not.toHaveBeenCalled();
    expect(mocks.forms).not.toHaveBeenCalled();
    expect(mocks.reports).toHaveBeenCalled();
  });
});
