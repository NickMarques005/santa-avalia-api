import { Types } from "mongoose";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  findPublicEventBySlug: vi.fn(),
  findPublicEventsPage: vi.fn(),
  countPublicEvents: vi.fn(),
  findPublicEventRefs: vi.fn(),
  findPublicPeople: vi.fn(),
  findPublicEventPersonIds: vi.fn(),
  countPublicProjectsByEventIds: vi.fn(),
  findEventIdsWithPublicProjects: vi.fn(),
  findPublicProjectPreviewsByEventIds: vi.fn(),
  countDisciplines: vi.fn(),
  findDisciplines: vi.fn(),
}));

vi.mock("../repositories/publicEvent.repository", () => ({
  findPublicEventBySlug: mocks.findPublicEventBySlug,
  findPublicEventsPage: mocks.findPublicEventsPage,
  countPublicEvents: mocks.countPublicEvents,
  findPublicEventRefs: mocks.findPublicEventRefs,
  findPublicPeople: mocks.findPublicPeople,
  findPublicEventPersonIds: mocks.findPublicEventPersonIds,
}));
vi.mock("../repositories/publicProject.repository", () => ({
  countPublicProjectsByEventIds: mocks.countPublicProjectsByEventIds,
  findEventIdsWithPublicProjects: mocks.findEventIdsWithPublicProjects,
  findPublicProjectPreviewsByEventIds: mocks.findPublicProjectPreviewsByEventIds,
}));
vi.mock("@domains/disciplines/repositories/discipline.repository", () => ({
  countDisciplines: mocks.countDisciplines,
  findDisciplines: mocks.findDisciplines,
}));

import { NotFoundError } from "@utils/errors";
import {
  getPublicEventBySlugService,
  getPublicEventsLandingService,
  listPublicEventCollaboratorsService,
  listPublicEventDisciplinesService,
  listPublicEventOptionsService,
  listPublicEventsService,
  listPublicLiveEventsService,
  resolvePublicEventBySlug,
} from "./publicEvent.service";

// Regras provadas: o service SEMPRE aplica a visibilidade do visitante (filtro vem de
// buildPublicEventFilter), responde 404 genérico, devolve o slug vigente para links antigos
// e respeita display.* sem consultar o que está escondido.

const OID = (n: number) => new Types.ObjectId(n.toString(16).padStart(24, "0"));
const ANON = { authenticated: false };
const LOGGED = { authenticated: true };

const listRow = (n: number, extra: Record<string, unknown> = {}) => ({
  _id: OID(n),
  slug: `evento-${n}-a48dd0dc`,
  name: `Evento ${n}`,
  status: "upcoming",
  effectiveStartAt: new Date("2026-11-10T12:00:00.000Z"),
  effectiveEndAt: new Date("2026-11-11T12:00:00.000Z"),
  memberCount: 3,
  ...extra,
});
const detailRow = (extra: Record<string, unknown> = {}) => ({
  ...listRow(1),
  organizerIds: [OID(10)],
  memberPreviewIds: [OID(11)],
  ...extra,
});

const visibilitiesOf = (filter: Record<string, unknown>) =>
  (filter["settings.visibility"] as { $in: string[] }).$in;

beforeEach(() => {
  vi.clearAllMocks();
  mocks.countPublicProjectsByEventIds.mockResolvedValue(new Map());
  mocks.findPublicPeople.mockResolvedValue(new Map());
  mocks.countDisciplines.mockResolvedValue(0);
  mocks.findDisciplines.mockResolvedValue([]);
  mocks.findEventIdsWithPublicProjects.mockResolvedValue([]);
  mocks.findPublicProjectPreviewsByEventIds.mockResolvedValue(new Map());
});

describe("listPublicEventsService", () => {
  const query = { page: 1, limit: 20, status: "all" as const, sort: "eventDate" as const };

  it("força publicado + visibilidade do visitante e só os status públicos", async () => {
    mocks.findPublicEventsPage.mockResolvedValue([]);
    mocks.countPublicEvents.mockResolvedValue(0);

    await listPublicEventsService(query, ANON);
    const { filter } = mocks.findPublicEventsPage.mock.calls[0][0];
    expect(filter.isPublished).toBe(true);
    expect(visibilitiesOf(filter)).toEqual(["public"]);
    expect(filter.status.$in).not.toContain("draft");
    expect(filter.status.$in).not.toContain("cancelled");

    await listPublicEventsService(query, LOGGED);
    expect(visibilitiesOf(mocks.findPublicEventsPage.mock.calls[1][0].filter)).toEqual(["public", "internal"]);
  });

  it("status específico vira filtro; busca vira regex sem acento em nome e local", async () => {
    mocks.findPublicEventsPage.mockResolvedValue([]);
    mocks.countPublicEvents.mockResolvedValue(0);

    await listPublicEventsService({ ...query, status: "in_progress", search: "Engenharía" }, ANON);
    const { filter } = mocks.findPublicEventsPage.mock.calls[0][0];
    expect(filter.status).toEqual({ $in: ["in_progress"] });
    expect(filter.$or).toHaveLength(2);
    expect(filter.$or[0]).toHaveProperty("name.$options", "i");
    expect(filter.$or[1]).toHaveProperty(["location.name", "$options"], "i");
  });

  it("pagina com skip/limit e devolve total/totalPages; o total usa o MESMO filtro", async () => {
    mocks.findPublicEventsPage.mockResolvedValue([listRow(1), listRow(2)]);
    mocks.countPublicEvents.mockResolvedValue(45);
    mocks.countPublicProjectsByEventIds.mockResolvedValue(new Map([[String(OID(2)), 6]]));

    const result = await listPublicEventsService({ ...query, page: 3, limit: 20 }, ANON);

    const call = mocks.findPublicEventsPage.mock.calls[0][0];
    expect(call).toMatchObject({ skip: 40, limit: 20, sort: "eventDate" });
    expect(mocks.countPublicEvents).toHaveBeenCalledWith(call.filter);
    expect(result).toMatchObject({ total: 45, page: 3, limit: 20, totalPages: 3 });
    expect(result.items.map((e) => e.projectCount)).toEqual([0, 6]);
  });
});

describe("getPublicEventsLandingService", () => {
  it("monta hero, próximos e recentes com o status e a ordenação de cada recorte", async () => {
    mocks.findPublicEventsPage
      .mockResolvedValueOnce([listRow(1, { status: "in_progress" })])
      .mockResolvedValueOnce([listRow(2)])
      .mockResolvedValueOnce([listRow(3, { status: "completed" })]);

    const landing = await getPublicEventsLandingService(ANON);

    const calls = mocks.findPublicEventsPage.mock.calls.map((c) => c[0]);
    expect(calls.map((c) => c.filter.status.$in)).toEqual([["in_progress"], ["upcoming"], ["closed", "completed"]]);
    expect(calls.map((c) => c.sort)).toEqual(["eventDate", "eventDate", "dateDesc"]);
    expect(calls.every((c) => visibilitiesOf(c.filter).join() === "public")).toBe(true);
    expect(landing.inProgress).toHaveLength(1);
    expect(landing.upcoming).toHaveLength(1);
    expect(landing.recent).toHaveLength(1);
    // uma única agregação de contagem para os três recortes
    expect(mocks.countPublicProjectsByEventIds).toHaveBeenCalledTimes(1);
  });
});

describe("listPublicLiveEventsService", () => {
  it("lista só em andamento com a visibilidade do visitante e anexa a prévia de projetos", async () => {
    mocks.findPublicEventsPage.mockResolvedValue([
      listRow(1, { status: "in_progress" }),
      listRow(2, { status: "in_progress", display: { showProjects: false } }),
    ]);
    mocks.countPublicProjectsByEventIds.mockResolvedValue(new Map([[String(OID(1)), 5], [String(OID(2)), 3]]));
    const preview = [{ _id: OID(50), name: "Projeto A", image: { url: "https://img/a.png" } }];
    mocks.findPublicProjectPreviewsByEventIds.mockResolvedValue(
      new Map([[String(OID(1)), preview], [String(OID(2)), preview]]),
    );

    const result = await listPublicLiveEventsService(ANON);

    const call = mocks.findPublicEventsPage.mock.calls[0][0];
    expect(call.filter.status.$in).toEqual(["in_progress"]);
    expect(visibilitiesOf(call.filter)).toEqual(["public"]);
    expect(result[0].projectsPreview).toEqual([
      { id: String(OID(50)), name: "Projeto A", avatarUrl: "https://img/a.png" },
    ]);
    // organizador escondeu os projetos: nem prévia nem contagem vazam
    expect(result[1].projectsPreview).toEqual([]);
    expect(result[1].projectCount).toBe(0);
  });

  it("não consulta projetos quando não há evento em andamento", async () => {
    mocks.findPublicEventsPage.mockResolvedValue([]);
    expect(await listPublicLiveEventsService(LOGGED)).toEqual([]);
    expect(mocks.findPublicProjectPreviewsByEventIds).not.toHaveBeenCalled();
  });
});

describe("resolvePublicEventBySlug / getPublicEventBySlugService", () => {
  it("slug com formato impossível → 404 sem consultar o banco", async () => {
    await expect(resolvePublicEventBySlug("../etc/passwd", ANON)).rejects.toBeInstanceOf(NotFoundError);
    await expect(resolvePublicEventBySlug("Maiúscula", ANON)).rejects.toBeInstanceOf(NotFoundError);
    expect(mocks.findPublicEventBySlug).not.toHaveBeenCalled();
  });

  it("evento fora da regra (privado, rascunho, inexistente...) → 404 genérico", async () => {
    mocks.findPublicEventBySlug.mockResolvedValue(null);
    const error = await resolvePublicEventBySlug("evento-a48dd0dc", ANON).catch((e) => e);
    expect(error).toBeInstanceOf(NotFoundError);
    expect(error.message).toBe("Evento não encontrado.");
  });

  it("acesso direto aceita unlisted; internal só para logado; private nunca", async () => {
    mocks.findPublicEventBySlug.mockResolvedValue(detailRow());

    await resolvePublicEventBySlug("evento-1-a48dd0dc", ANON);
    await resolvePublicEventBySlug("evento-1-a48dd0dc", LOGGED);

    const [anonCall, loggedCall] = mocks.findPublicEventBySlug.mock.calls;
    expect(visibilitiesOf(anonCall[1])).toEqual(["public", "unlisted"]);
    expect(visibilitiesOf(loggedCall[1])).toEqual(["public", "internal", "unlisted"]);
    expect(visibilitiesOf(anonCall[1])).not.toContain("private");
    expect(visibilitiesOf(loggedCall[1])).not.toContain("private");
  });

  it("slug antigo: devolve o slug vigente em canonicalSlug", async () => {
    mocks.findPublicEventBySlug.mockResolvedValue(detailRow({ slug: "nome-novo-a48dd0dc" }));

    const details = await getPublicEventBySlugService("nome-antigo-a48dd0dc", ANON);
    expect(details.canonicalSlug).toBe("nome-novo-a48dd0dc");
    expect(mocks.findPublicEventBySlug.mock.calls[0][0]).toBe("nome-antigo-a48dd0dc");
  });

  it("display.showMembers=false: nem busca os usuários; showDisciplines=false: nem conta disciplinas", async () => {
    mocks.findPublicEventBySlug.mockResolvedValue(
      detailRow({ display: { showMembers: false, showDisciplines: false } }),
    );

    const details = await getPublicEventBySlugService("evento-1-a48dd0dc", ANON);
    expect(mocks.findPublicPeople).toHaveBeenCalledWith([]);
    expect(mocks.countDisciplines).not.toHaveBeenCalled();
    expect(details.organizers).toEqual([]);
    expect(details.disciplineCount).toBe(0);
    expect(details.display).toEqual({ showProjects: true, showDisciplines: false, showMembers: false });
  });

  it("visível: resolve organizadores/prévia, conta disciplinas e projetos", async () => {
    mocks.findPublicEventBySlug.mockResolvedValue(detailRow());
    mocks.countDisciplines.mockResolvedValue(4);
    mocks.countPublicProjectsByEventIds.mockResolvedValue(new Map([[String(OID(1)), 9]]));

    const details = await getPublicEventBySlugService("evento-1-a48dd0dc", ANON);
    expect(mocks.findPublicPeople).toHaveBeenCalledWith([OID(10), OID(11)]);
    expect(mocks.countDisciplines).toHaveBeenCalledWith({ eventId: String(OID(1)) });
    expect(details.disciplineCount).toBe(4);
    expect(details.projectCount).toBe(9);
  });
});

describe("listPublicEventDisciplinesService", () => {
  const query = { page: 1, limit: 50 };

  it("organizador escondeu as disciplinas: lista vazia sem consultar disciplinas", async () => {
    mocks.findPublicEventBySlug.mockResolvedValue(detailRow({ display: { showDisciplines: false } }));

    const page = await listPublicEventDisciplinesService("evento-1-a48dd0dc", query, ANON);
    expect(page.items).toEqual([]);
    expect(page.total).toBe(0);
    expect(mocks.findDisciplines).not.toHaveBeenCalled();
  });

  it("devolve só o shape público (id, nome, descrição, avatar)", async () => {
    mocks.findPublicEventBySlug.mockResolvedValue(detailRow());
    mocks.findDisciplines.mockResolvedValue([
      {
        _id: OID(70),
        name: "Eletrônica",
        description: "Circuitos",
        image: { url: "https://cdn.exemplo/d.jpg" },
        academicResponsibles: [{ name: "Prof", email: "prof@escola.com" }],
        eventId: String(OID(1)),
      },
    ]);
    mocks.countDisciplines.mockResolvedValue(1);

    const page = await listPublicEventDisciplinesService("evento-1-a48dd0dc", query, ANON);
    expect(page.items).toEqual([
      { id: String(OID(70)), name: "Eletrônica", description: "Circuitos", avatarUrl: "https://cdn.exemplo/d.jpg" },
    ]);
    expect(JSON.stringify(page)).not.toContain("prof@escola.com");
    expect(mocks.findDisciplines).toHaveBeenCalledWith({ eventId: String(OID(1)), skip: 0, limit: 50 });
  });
});

describe("listPublicEventCollaboratorsService", () => {
  const person = (n: number, extra: Record<string, unknown> = {}) => ({
    _id: OID(n),
    name: `Pessoa ${n}`,
    username: `pessoa${n}`,
    avatar: `https://cdn.exemplo/${n}.jpg`,
    ...extra,
  });

  it("organizador escondeu os membros: lista vazia sem consultar pessoas", async () => {
    mocks.findPublicEventBySlug.mockResolvedValue(detailRow({ display: { showMembers: false } }));

    const page = await listPublicEventCollaboratorsService("evento-1-a48dd0dc", { page: 1, limit: 50 }, ANON);

    expect(page.items).toEqual([]);
    expect(page.total).toBe(0);
    expect(mocks.findPublicEventPersonIds).not.toHaveBeenCalled();
    expect(mocks.findPublicPeople).not.toHaveBeenCalled();
  });

  it("pagina na ordem do evento (organizadores primeiro) e só busca as pessoas da página", async () => {
    mocks.findPublicEventBySlug.mockResolvedValue(detailRow());
    mocks.findPublicEventPersonIds.mockResolvedValue([OID(10), OID(11), OID(12)]);
    mocks.findPublicPeople.mockResolvedValue(new Map([[String(OID(12)), person(12)]]));

    const page = await listPublicEventCollaboratorsService("evento-1-a48dd0dc", { page: 2, limit: 2 }, ANON);

    expect(mocks.findPublicEventPersonIds).toHaveBeenCalledWith(OID(1));
    expect(mocks.findPublicPeople).toHaveBeenCalledWith([OID(12)]);
    expect(page.total).toBe(3);
    expect(page.items.map((item) => item.name)).toEqual(["Pessoa 12"]);
  });

  it("devolve só o shape público (id, nome, username, avatar) e pula quem foi apagado/anonimizado", async () => {
    mocks.findPublicEventBySlug.mockResolvedValue(detailRow());
    mocks.findPublicEventPersonIds.mockResolvedValue([OID(10), OID(11)]);
    mocks.findPublicPeople.mockResolvedValue(
      new Map([[String(OID(10)), person(10, { email: "ana@escola.com", uid: "firebase-uid", role: "administrador" })]]),
    );

    const page = await listPublicEventCollaboratorsService("evento-1-a48dd0dc", { page: 1, limit: 50 }, ANON);

    expect(page.items).toEqual([
      { id: String(OID(10)), name: "Pessoa 10", username: "pessoa10", avatarUrl: "https://cdn.exemplo/10.jpg" },
    ]);
    expect(JSON.stringify(page)).not.toMatch(/ana@escola|firebase-uid|administrador/);
  });
});

describe("listPublicEventOptionsService", () => {
  it("só eventos listáveis com projeto público e que não esconderam os projetos", async () => {
    mocks.findEventIdsWithPublicProjects.mockResolvedValue([OID(1), OID(2)]);
    mocks.findPublicEventRefs.mockResolvedValue([
      { _id: OID(1), slug: "evento-1-a48dd0dc", name: "Evento 1", image: { url: "u" }, status: "completed" },
    ]);
    mocks.countPublicEvents.mockResolvedValue(1);

    const page = await listPublicEventOptionsService({ page: 1, limit: 20, search: "evento" }, ANON);

    const { filter } = mocks.findPublicEventRefs.mock.calls[0][0];
    expect(filter._id).toEqual({ $in: [OID(1), OID(2)] });
    expect(filter["settings.display.showProjects"]).toEqual({ $ne: false });
    expect(visibilitiesOf(filter)).toEqual(["public"]);
    expect(filter.name).toHaveProperty("$options", "i");
    expect(page.items).toEqual([{ slug: "evento-1-a48dd0dc", name: "Evento 1", imageUrl: "u" }]);
  });
});
