import { Types } from "mongoose";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  findPublicEventBySlug: vi.fn(),
  findPublicEventsPage: vi.fn(),
  countPublicEvents: vi.fn(),
  findPublicEventRefs: vi.fn(),
  findPublicEventRefById: vi.fn(),
  findPublicPeople: vi.fn(),
  countPublicProjectsByEventIds: vi.fn(),
  findEventIdsWithPublicProjects: vi.fn(),
  findPublicProjectsPage: vi.fn(),
  countPublicProjects: vi.fn(),
  findPublicProjectBySlug: vi.fn(),
  countDisciplines: vi.fn(),
  findDisciplines: vi.fn(),
  findPublicResultsByProjects: vi.fn(),
  findPublicResultsByEvent: vi.fn(),
  findPublicEvaluationsByProject: vi.fn(),
  findProjectGroupEmails: vi.fn(),
  findPublicProjectsByIds: vi.fn(),
  isEventEvaluationsManager: vi.fn(),
  findEventManageActions: vi.fn(),
  findRankableProjects: vi.fn(),
}));

vi.mock("../repositories/publicEvent.repository", () => ({
  findPublicEventBySlug: mocks.findPublicEventBySlug,
  findPublicEventsPage: mocks.findPublicEventsPage,
  countPublicEvents: mocks.countPublicEvents,
  findPublicEventRefs: mocks.findPublicEventRefs,
  findPublicEventRefById: mocks.findPublicEventRefById,
  findPublicPeople: mocks.findPublicPeople,
}));
vi.mock("../repositories/publicProject.repository", () => ({
  countPublicProjectsByEventIds: mocks.countPublicProjectsByEventIds,
  findEventIdsWithPublicProjects: mocks.findEventIdsWithPublicProjects,
  findPublicProjectsPage: mocks.findPublicProjectsPage,
  countPublicProjects: mocks.countPublicProjects,
  findPublicProjectBySlug: mocks.findPublicProjectBySlug,
}));
vi.mock("../repositories/publicResults.repository", () => ({
  findPublicResultsByProjects: mocks.findPublicResultsByProjects,
  findPublicResultsByEvent: mocks.findPublicResultsByEvent,
  findPublicEvaluationsByProject: mocks.findPublicEvaluationsByProject,
  findProjectGroupEmails: mocks.findProjectGroupEmails,
  findPublicProjectsByIds: mocks.findPublicProjectsByIds,
}));
vi.mock("./publicEventPermissions.service", () => ({
  isEventEvaluationsManager: mocks.isEventEvaluationsManager,
  findEventManageActions: mocks.findEventManageActions,
}));
vi.mock("@domains/evaluations/repositories/projectResult.repository", () => ({
  ProjectResultRepository: { findRankableProjects: mocks.findRankableProjects },
}));
vi.mock("@domains/disciplines/repositories/discipline.repository", () => ({
  countDisciplines: mocks.countDisciplines,
  findDisciplines: mocks.findDisciplines,
}));

import { NotFoundError } from "@utils/errors";
import {
  getPublicProjectBySlugService,
  getPublicProjectRankingService,
  listPublicEventProjectsService,
  listPublicProjectsService,
  resolveAppliedProjectSort,
} from "./publicProject.service";

// Regras provadas: projeto só é público se o evento-pai também for; nota nunca sai e nem ordena
// enquanto o gate de resultados estiver fechado; e a saída nunca traz e-mail/RA dos integrantes.

const OID = (n: number) => new Types.ObjectId(n.toString(16).padStart(24, "0"));
const ANON = { authenticated: false };
const LOGGED = { authenticated: true };

const eventRef = (n: number, extra: Record<string, unknown> = {}) => ({
  _id: OID(n),
  slug: `evento-${n}-a48dd0dc`,
  name: `Evento ${n}`,
  image: { url: `https://cdn.exemplo/e${n}.jpg` },
  status: "completed",
  ...extra,
});
const projectRow = (n: number, eventN: number, extra: Record<string, unknown> = {}) => ({
  _id: OID(n),
  slug: `projeto-${n}-b1c2d3e4`,
  name: `Projeto ${n}`,
  description: "Descrição",
  image: { url: `https://cdn.exemplo/p${n}.jpg` },
  eventId: OID(eventN),
  createdAt: new Date("2026-10-01T10:00:00.000Z"),
  ...extra,
});

const visibilitiesOf = (filter: Record<string, unknown>) =>
  (filter["settings.visibility"] as { $in: string[] }).$in;

beforeEach(() => {
  vi.clearAllMocks();
  // Padrão: todo resultado do evento está no universo oficial do ranking.
  mocks.findRankableProjects.mockImplementation(async (eventId: string) =>
    ((await mocks.findPublicResultsByEvent(new Types.ObjectId(eventId))) ?? []).map((row: { projectId: string }) => ({
      id: row.projectId,
      name: "",
      image: null,
    })),
  );
  mocks.findPublicProjectsPage.mockResolvedValue([]);
  mocks.countPublicProjects.mockResolvedValue(0);
  mocks.findPublicEventRefs.mockResolvedValue([]);
  mocks.findDisciplines.mockResolvedValue([]);
  mocks.findPublicResultsByProjects.mockResolvedValue([]);
  mocks.findPublicResultsByEvent.mockResolvedValue([]);
  mocks.findPublicEvaluationsByProject.mockResolvedValue([]);
  mocks.findProjectGroupEmails.mockResolvedValue([]);
  mocks.findPublicProjectsByIds.mockResolvedValue([]);
  mocks.findPublicPeople.mockResolvedValue(new Map());
  mocks.isEventEvaluationsManager.mockResolvedValue(false);
  mocks.findEventManageActions.mockResolvedValue({ canManageSettings: false, canPublish: false });
});

describe("resolveAppliedProjectSort", () => {
  it("ordenar por nota cai em dateDesc enquanto os resultados não estão liberados", () => {
    expect(resolveAppliedProjectSort("gradeDesc")).toBe("dateDesc");
    expect(resolveAppliedProjectSort("gradeAsc")).toBe("dateDesc");
  });

  it("evento com resultados publicados libera a ordenação por nota", () => {
    const event = { status: "completed", resultsPublishedAt: new Date(), rankFrozenAt: new Date() };
    expect(resolveAppliedProjectSort("gradeDesc", event)).toBe("gradeDesc");
    expect(resolveAppliedProjectSort("gradeAsc", event)).toBe("gradeAsc");
    expect(resolveAppliedProjectSort("gradeDesc", { status: "completed", rankFrozenAt: new Date() })).toBe("dateDesc");
  });

  it("as demais ordenações passam intactas", () => {
    expect(resolveAppliedProjectSort("nameAsc")).toBe("nameAsc");
    expect(resolveAppliedProjectSort("dateAsc")).toBe("dateAsc");
  });
});

describe("listPublicProjectsService", () => {
  const query = { page: 1, limit: 20, sort: "dateDesc" as const };

  it("sem evento elegível: página vazia, sem consultar projetos", async () => {
    const page = await listPublicProjectsService(query, ANON);
    expect(page).toMatchObject({ items: [], total: 0, totalPages: 0, sort: "dateDesc" });
    expect(mocks.findPublicProjectsPage).not.toHaveBeenCalled();
  });

  it("eventos elegíveis: visibilidade do visitante e display.showProjects", async () => {
    await listPublicProjectsService(query, ANON);
    await listPublicProjectsService(query, LOGGED);

    const [anonFilter, loggedFilter] = mocks.findPublicEventRefs.mock.calls.map((c) => c[0].filter);
    expect(visibilitiesOf(anonFilter)).toEqual(["public"]);
    expect(visibilitiesOf(loggedFilter)).toEqual(["public", "internal"]);
    expect(anonFilter["settings.display.showProjects"]).toEqual({ $ne: false });
    expect(anonFilter.isPublished).toBe(true);
  });

  it("filtro events= vira $in de slugs", async () => {
    await listPublicProjectsService({ ...query, events: ["a-a48dd0dc", "b-a48dd0dc"] }, ANON);
    expect(mocks.findPublicEventRefs.mock.calls[0][0].filter.slug).toEqual({
      $in: ["a-a48dd0dc", "b-a48dd0dc"],
    });
  });

  it("monta o filtro de projetos só com eventos elegíveis e devolve itens com evento", async () => {
    mocks.findPublicEventRefs.mockResolvedValue([eventRef(1), eventRef(2)]);
    mocks.findPublicProjectsPage.mockResolvedValue([projectRow(50, 2)]);
    mocks.countPublicProjects.mockResolvedValue(21);

    const page = await listPublicProjectsService({ ...query, page: 2, limit: 20 }, ANON);

    const call = mocks.findPublicProjectsPage.mock.calls[0][0];
    expect(call.filter.eventId).toEqual({ $in: [OID(1), OID(2)] });
    expect(call.filter.isPublished).toBe(true);
    expect(call).toMatchObject({ skip: 20, limit: 20, sort: "dateDesc" });
    expect(mocks.countPublicProjects).toHaveBeenCalledWith(call.filter);
    expect(page).toMatchObject({ total: 21, totalPages: 2, page: 2 });
    expect(page.items[0]).toMatchObject({
      slug: "projeto-50-b1c2d3e4",
      eventSlug: "evento-2-a48dd0dc",
      eventName: "Evento 2",
      avgGrade: null,
      evaluationsCount: null,
    });
  });

  it("ordenar por nota: aplica dateDesc e informa em sort (não vaza a ordem das notas)", async () => {
    mocks.findPublicEventRefs.mockResolvedValue([eventRef(1)]);

    const page = await listPublicProjectsService({ ...query, sort: "gradeDesc" }, ANON);
    expect(page.sort).toBe("dateDesc");
    expect(mocks.findPublicProjectsPage.mock.calls[0][0].sort).toBe("dateDesc");
  });

  it("a busca também acha projetos pelo NOME do evento, ignorando acento", async () => {
    mocks.findPublicEventRefs.mockResolvedValue([
      eventRef(1, { name: "Feira de Ciências" }),
      eventRef(2, { name: "Hackathon" }),
    ]);

    await listPublicProjectsService({ ...query, search: "ciencias" }, ANON);

    const { filter } = mocks.findPublicProjectsPage.mock.calls[0][0];
    expect(filter.$or).toHaveLength(3);
    expect(filter.$or[2]).toEqual({ eventId: { $in: [OID(1)] } });
  });

  it("nunca devolve e-mail/RA, nem para projeto cujo dado bruto os tenha", async () => {
    mocks.findPublicEventRefs.mockResolvedValue([eventRef(1)]);
    mocks.findPublicProjectsPage.mockResolvedValue([
      projectRow(50, 1, { groupMembers: [{ name: "Lia", email: "lia@escola.com", ra: "RA-1" }], totalGrade: 9.9 }),
    ]);
    mocks.countPublicProjects.mockResolvedValue(1);

    const json = JSON.stringify(await listPublicProjectsService(query, ANON));
    expect(json).not.toContain("lia@escola.com");
    expect(json).not.toContain("RA-1");
    expect(json).not.toContain("9.9");
  });
});

describe("listPublicEventProjectsService (aba Projetos do evento)", () => {
  const query = { page: 1, limit: 12, sort: "dateDesc" as const };
  const eventRow = (extra: Record<string, unknown> = {}) => ({
    ...eventRef(1),
    memberCount: 1,
    organizerIds: [],
    memberPreviewIds: [],
    ...extra,
  });

  it("evento inexistente/fora da regra → 404", async () => {
    mocks.findPublicEventBySlug.mockResolvedValue(null);
    await expect(
      listPublicEventProjectsService("evento-1-a48dd0dc", query, ANON),
    ).rejects.toBeInstanceOf(NotFoundError);
    expect(mocks.findPublicProjectsPage).not.toHaveBeenCalled();
  });

  it("organizador escondeu os projetos: vazio sem consultar", async () => {
    mocks.findPublicEventBySlug.mockResolvedValue(eventRow({ display: { showProjects: false } }));

    const page = await listPublicEventProjectsService("evento-1-a48dd0dc", query, ANON);
    expect(page.items).toEqual([]);
    expect(mocks.findPublicProjectsPage).not.toHaveBeenCalled();
  });

  it("lista só os projetos do evento (acesso direto)", async () => {
    mocks.findPublicEventBySlug.mockResolvedValue(eventRow());
    mocks.findPublicProjectsPage.mockResolvedValue([projectRow(50, 1)]);
    mocks.countPublicProjects.mockResolvedValue(1);

    const page = await listPublicEventProjectsService("evento-1-a48dd0dc", query, ANON);
    expect(mocks.findPublicProjectsPage.mock.calls[0][0].filter.eventId).toEqual({ $in: [OID(1)] });
    expect(visibilitiesOf(mocks.findPublicEventBySlug.mock.calls[0][1])).toContain("unlisted");
    expect(page.items).toHaveLength(1);
  });
});

describe("getPublicProjectBySlugService", () => {
  const row = (extra: Record<string, unknown> = {}) =>
    projectRow(50, 1, {
      groupMembers: [{ id: "m1", name: "Lia", avatar: "", isLeader: true }],
      disciplineIds: [OID(70)],
      ...extra,
    });

  it("formato de slug impossível → 404 sem consultar", async () => {
    await expect(getPublicProjectBySlugService("X/Y", ANON)).rejects.toBeInstanceOf(NotFoundError);
    expect(mocks.findPublicProjectBySlug).not.toHaveBeenCalled();
  });

  it("projeto inexistente/não publicado → 404", async () => {
    mocks.findPublicProjectBySlug.mockResolvedValue(null);
    const error = await getPublicProjectBySlugService("projeto-b1c2d3e4", ANON).catch((e) => e);
    expect(error).toBeInstanceOf(NotFoundError);
    expect(error.message).toBe("Projeto não encontrado.");
  });

  it("evento-pai fora da regra de visibilidade → 404 igual ao inexistente", async () => {
    mocks.findPublicProjectBySlug.mockResolvedValue(row());
    mocks.findPublicEventRefById.mockResolvedValue(null);

    await expect(getPublicProjectBySlugService("projeto-50-b1c2d3e4", ANON)).rejects.toBeInstanceOf(NotFoundError);
    const [eventId, filter] = mocks.findPublicEventRefById.mock.calls[0];
    expect(eventId).toEqual(OID(1));
    expect(visibilitiesOf(filter)).toEqual(["public", "unlisted"]);
  });

  it("evento escondeu os projetos → 404", async () => {
    mocks.findPublicProjectBySlug.mockResolvedValue(row());
    mocks.findPublicEventRefById.mockResolvedValue(eventRef(1, { display: { showProjects: false } }));

    await expect(getPublicProjectBySlugService("projeto-50-b1c2d3e4", ANON)).rejects.toBeInstanceOf(NotFoundError);
  });

  it("slug antigo: devolve o slug vigente em canonicalSlug", async () => {
    mocks.findPublicProjectBySlug.mockResolvedValue(row({ slug: "nome-novo-b1c2d3e4" }));
    mocks.findPublicEventRefById.mockResolvedValue(eventRef(1));

    const details = await getPublicProjectBySlugService("nome-antigo-b1c2d3e4", ANON);
    expect(details.canonicalSlug).toBe("nome-novo-b1c2d3e4");
    expect(mocks.findPublicProjectBySlug).toHaveBeenCalledWith("nome-antigo-b1c2d3e4");
  });

  it("visível: disciplinas, evento, integrantes sem e-mail/RA e resultados vazios", async () => {
    mocks.findPublicProjectBySlug.mockResolvedValue(
      row({ groupMembers: [{ id: "m1", name: "Lia", isLeader: true, email: "lia@escola.com", ra: "RA-1" }] }),
    );
    mocks.findPublicEventRefById.mockResolvedValue(eventRef(1));
    mocks.findDisciplines.mockResolvedValue([
      { _id: OID(70), name: "Eletrônica", description: "d", image: { url: "u" } },
    ]);

    const details = await getPublicProjectBySlugService("projeto-50-b1c2d3e4", LOGGED);

    expect(mocks.findDisciplines).toHaveBeenCalledWith({ ids: [String(OID(70))], limit: 50 });
    expect(details.disciplines).toEqual([{ id: String(OID(70)), name: "Eletrônica", description: "d", avatarUrl: "u" }]);
    expect(details.event).toEqual({ slug: "evento-1-a48dd0dc", name: "Evento 1", avatarUrl: "https://cdn.exemplo/e1.jpg" });
    expect(details.groupMembers).toEqual([{ id: "m1", name: "Lia", avatarUrl: null, isLeader: true }]);
    expect(details.evaluations).toEqual([]);
    expect(details.avgGrade).toBeNull();
    const json = JSON.stringify(details);
    expect(json).not.toContain("lia@escola.com");
    expect(json).not.toContain("RA-1");
  });

  it("evento escondeu as disciplinas: nem consulta", async () => {
    mocks.findPublicProjectBySlug.mockResolvedValue(row());
    mocks.findPublicEventRefById.mockResolvedValue(eventRef(1, { display: { showDisciplines: false } }));

    const details = await getPublicProjectBySlugService("projeto-50-b1c2d3e4", ANON);
    expect(mocks.findDisciplines).not.toHaveBeenCalled();
    expect(details.disciplines).toEqual([]);
  });
});

describe("getPublicProjectRankingService", () => {
  it("nenhum evento publicado na janela: lista vazia", async () => {
    const ranking = await getPublicProjectRankingService({ limit: 10 }, ANON);
    expect(ranking).toEqual([]);
  });
});

// ─── Resultados publicados ──────────────────────────────────────────────────────────────────────
const T0 = new Date("2026-10-10T12:00:00.000Z");
const published = (n: number, extra: Record<string, unknown> = {}) =>
  eventRef(n, { status: "completed", resultsPublishedAt: T0, rankFrozenAt: T0, ...extra });
const resultRow = (projectId: number, eventN: number, over: Record<string, unknown> = {}) => ({
  projectId: String(OID(projectId)),
  eventId: OID(eventN),
  finalPercentage: 87.5,
  displayScore: 8.75,
  displayMaxScore: 10,
  evaluationsCount: 4,
  ...over,
});

describe("resultados publicados — listas", () => {
  const query = { page: 1, limit: 20, sort: "dateDesc" as const };

  it("lista global: só projetos de evento PUBLICADO ganham nota; os demais seguem null (e nem consultam)", async () => {
    mocks.findPublicEventRefs.mockResolvedValue([published(1), eventRef(2)]);
    mocks.findPublicProjectsPage.mockResolvedValue([projectRow(50, 1), projectRow(51, 2)]);
    mocks.countPublicProjects.mockResolvedValue(2);
    mocks.findPublicResultsByProjects.mockResolvedValue([resultRow(50, 1)]);

    const page = await listPublicProjectsService(query, ANON);

    expect(mocks.findPublicResultsByProjects).toHaveBeenCalledWith([OID(50)]);
    expect(page.items.map((i) => [i.id, i.avgGrade, i.evaluationsCount, i.maxScore])).toEqual([
      [String(OID(50)), 8.75, 4, 10],
      [String(OID(51)), null, null, null],
    ]);
  });

  it("lista global nunca ordena por nota, mesmo com evento publicado", async () => {
    mocks.findPublicEventRefs.mockResolvedValue([published(1)]);
    const page = await listPublicProjectsService({ ...query, sort: "gradeDesc" }, ANON);
    expect(page.sort).toBe("dateDesc");
  });

  it("aba Projetos de evento publicado: ordena por nota e traz a nota", async () => {
    mocks.findPublicEventBySlug.mockResolvedValue({ ...published(1), memberCount: 1, organizerIds: [], memberPreviewIds: [] });
    mocks.findPublicProjectsPage.mockResolvedValue([projectRow(50, 1)]);
    mocks.countPublicProjects.mockResolvedValue(1);
    mocks.findPublicResultsByProjects.mockResolvedValue([resultRow(50, 1)]);

    const page = await listPublicEventProjectsService("evento-1-a48dd0dc", { page: 1, limit: 12, sort: "gradeDesc" }, ANON);

    expect(page.sort).toBe("gradeDesc");
    expect(mocks.findPublicProjectsPage.mock.calls[0][0].sort).toBe("gradeDesc");
    expect(page.items[0]).toMatchObject({ avgGrade: 8.75, evaluationsCount: 4, maxScore: 10 });
  });

  it("aba Projetos de evento NÃO publicado: nota por ordem cai em dateDesc e não há nota", async () => {
    mocks.findPublicEventBySlug.mockResolvedValue({ ...eventRef(1), memberCount: 1, organizerIds: [], memberPreviewIds: [] });
    mocks.findPublicProjectsPage.mockResolvedValue([projectRow(50, 1)]);
    mocks.countPublicProjects.mockResolvedValue(1);

    const page = await listPublicEventProjectsService("evento-1-a48dd0dc", { page: 1, limit: 12, sort: "gradeDesc" }, ANON);

    expect(page.sort).toBe("dateDesc");
    expect(mocks.findPublicResultsByProjects).toHaveBeenCalledWith([]);
    expect(page.items[0].avgGrade).toBeNull();
  });
});

describe("resultados publicados — detalhe do projeto", () => {
  const slug = "projeto-50-b1c2d3e4";
  const row = () =>
    projectRow(50, 1, { groupMembers: [{ id: "m1", name: "Lia", isLeader: true }], disciplineIds: [] });
  const evaluation = {
    id: "ev1",
    evaluatorId: String(OID(90)),
    formAssignmentId: "fa1",
    finalPercentage: 80,
    generalFeedback: "Parabéns pela horta",
    updatedAt: new Date("2026-10-09T10:00:00.000Z"),
  };
  const VERIFIED_AUTHOR = { authenticated: true, uid: "u-lia", email: "Lia@Escola.com", emailVerified: true };
  const MANAGER = { authenticated: true, uid: "u-org", email: "org@escola.com", emailVerified: true };

  beforeEach(() => {
    mocks.findPublicProjectBySlug.mockResolvedValue(row());
    mocks.findPublicResultsByProjects.mockResolvedValue([resultRow(50, 1)]);
    mocks.findPublicEvaluationsByProject.mockResolvedValue([evaluation]);
    mocks.findProjectGroupEmails.mockResolvedValue([{ email: "lia@escola.com" }, { email: null }]);
    mocks.findPublicPeople.mockResolvedValue(new Map([[String(OID(90)), { name: "Profa. Ana", avatar: "https://cdn/ana.jpg" }]]));
  });

  it("evento não publicado: sem nota, sem avaliações e sem consultar resultados", async () => {
    mocks.findPublicEventRefById.mockResolvedValue(eventRef(1, { evaluation: { feedbackVisibleToPublic: true } }));

    const details = await getPublicProjectBySlugService(slug, ANON);

    expect(details.avgGrade).toBeNull();
    expect(details.evaluations).toEqual([]);
    expect(mocks.findPublicResultsByProjects).not.toHaveBeenCalled();
    expect(mocks.findPublicEvaluationsByProject).not.toHaveBeenCalled();
    expect(details.evaluationsAccess).toMatchObject({ state: "event_not_finished", audience: "public", preview: false });
  });

  it("publicado, feedback público desligado: visitante anônimo vê a nota mas não as avaliações", async () => {
    mocks.findPublicEventRefById.mockResolvedValue(published(1));

    const details = await getPublicProjectBySlugService(slug, ANON);

    expect(details).toMatchObject({ avgGrade: 8.75, evaluationsCount: 4, maxScore: 10, evaluations: [] });
    expect(details.evaluationsAccess.state).toBe("authors_only");
    expect(mocks.findPublicEvaluationsByProject).not.toHaveBeenCalled();
    expect(mocks.findProjectGroupEmails).not.toHaveBeenCalled();
  });

  it("publicado com feedbackVisibleToPublic: qualquer um vê as avaliações (nome do avaliador, nota na escala do evento)", async () => {
    mocks.findPublicEventRefById.mockResolvedValue(published(1, { evaluation: { feedbackVisibleToPublic: true } }));

    const details = await getPublicProjectBySlugService(slug, ANON);

    expect(details.evaluations).toEqual([
      {
        id: "ev1",
        evaluatorName: "Profa. Ana",
        evaluatorAvatarUrl: "https://cdn/ana.jpg",
        finalGrade: 8,
        generalFeedback: "Parabéns pela horta",
        feedbackHidden: false,
        submittedAt: "2026-10-09T10:00:00.000Z",
      },
    ]);
    // a flag aberta dispensa conferir quem é o autor (e ler e-mails)
    expect(mocks.findProjectGroupEmails).not.toHaveBeenCalled();
  });

  it("evento anônimo: o avaliador não é identificado — nem para o público, nem para o autor", async () => {
    mocks.findPublicEventRefById.mockResolvedValue(published(1, { evaluation: { feedbackVisibleToPublic: true, anonymous: true } }));

    const [evaluation1] = (await getPublicProjectBySlugService(slug, ANON)).evaluations;
    expect(evaluation1).toMatchObject({ evaluatorName: null, evaluatorAvatarUrl: null, generalFeedback: "Parabéns pela horta" });
    expect(mocks.findPublicPeople).not.toHaveBeenCalled();
  });

  it("autor logado com e-mail verificado vê as avaliações mesmo com a flag desligada", async () => {
    mocks.findPublicEventRefById.mockResolvedValue(published(1));

    const details = await getPublicProjectBySlugService(slug, VERIFIED_AUTHOR);

    expect(details.evaluations).toHaveLength(1);
    expect(details.evaluations[0].generalFeedback).toBe("Parabéns pela horta");
    expect(JSON.stringify(details)).not.toContain("escola.com");
  });

  it.each([
    ["e-mail não verificado", { authenticated: true, uid: "u1", email: "lia@escola.com", emailVerified: false }],
    ["e-mail de outra pessoa", { authenticated: true, uid: "u1", email: "outra@escola.com", emailVerified: true }],
    ["logado sem e-mail", { authenticated: true, uid: "u1", email: null, emailVerified: true }],
    ["anônimo", { authenticated: false }],
  ])("flag desligada + %s ⇒ nenhuma avaliação", async (_label, viewer) => {
    mocks.findPublicEventRefById.mockResolvedValue(published(1));
    const details = await getPublicProjectBySlugService(slug, viewer);
    expect(details.evaluations).toEqual([]);
  });

  it("gestão vê nota + avaliações em PRÉVIA com o evento terminado e resultados não publicados", async () => {
    mocks.findPublicEventRefById.mockResolvedValue(eventRef(1, { status: "closed", rankFrozenAt: T0, evaluation: { anonymous: true } }));
    mocks.isEventEvaluationsManager.mockResolvedValue(true);

    const details = await getPublicProjectBySlugService(slug, MANAGER);

    expect(mocks.isEventEvaluationsManager).toHaveBeenCalledWith(OID(1), "u-org");
    expect(details.avgGrade).toBe(8.75);
    // anonimato não esconde o avaliador da gestão
    expect(details.evaluations[0]).toMatchObject({ evaluatorName: "Profa. Ana", generalFeedback: "Parabéns pela horta" });
    expect(details.evaluationsAccess).toMatchObject({ state: "visible", audience: "manager", preview: true, evaluatorsAnonymous: true });
    expect(mocks.findProjectGroupEmails).not.toHaveBeenCalled();
  });

  it.each([
    [true, false, String(OID(1))],
    [false, false, null],
    [true, true, null],
  ])("settingsEventId: canManageSettings=%s, avaliações públicas=%s ⇒ %s", async (canManage, feedbackVisibleToPublic, expected) => {
    mocks.findPublicEventRefById.mockResolvedValue(eventRef(1, { status: "closed", rankFrozenAt: T0, evaluation: { feedbackVisibleToPublic } }));
    mocks.isEventEvaluationsManager.mockResolvedValue(true);
    mocks.findEventManageActions.mockResolvedValue({ canManageSettings: canManage, canPublish: false });

    const details = await getPublicProjectBySlugService(slug, MANAGER);

    expect(details.evaluationsAccess.settingsEventId).toBe(expected);
  });

  it.each([
    [true, String(OID(1))],
    [false, null],
  ])("publishEventId na prévia: canPublish=%s ⇒ %s", async (canPublish, expected) => {
    mocks.findPublicEventRefById.mockResolvedValue(eventRef(1, { status: "closed", rankFrozenAt: T0 }));
    mocks.isEventEvaluationsManager.mockResolvedValue(true);
    mocks.findEventManageActions.mockResolvedValue({ canManageSettings: false, canPublish });

    const details = await getPublicProjectBySlugService(slug, MANAGER);

    expect(details.evaluationsAccess).toMatchObject({ preview: true, publishEventId: expected });
  });

  it("não-gestão logado com evento terminado e não publicado: nada sai", async () => {
    mocks.findPublicEventRefById.mockResolvedValue(eventRef(1, { status: "closed", rankFrozenAt: T0 }));

    const details = await getPublicProjectBySlugService(slug, VERIFIED_AUTHOR);

    expect(details).toMatchObject({ avgGrade: null, evaluations: [] });
    expect(details.evaluationsAccess.state).toBe("results_unpublished");
    expect(mocks.findPublicResultsByProjects).not.toHaveBeenCalled();
  });

  it("evento em andamento: nem consulta a gestão", async () => {
    mocks.findPublicEventRefById.mockResolvedValue(eventRef(1, { status: "in_progress" }));

    const details = await getPublicProjectBySlugService(slug, MANAGER);

    expect(mocks.isEventEvaluationsManager).not.toHaveBeenCalled();
    expect(details.evaluationsAccess.state).toBe("event_not_finished");
  });

  it("lista liberada mas sem avaliações enviadas ⇒ state no_evaluations", async () => {
    mocks.findPublicEventRefById.mockResolvedValue(published(1, { evaluation: { feedbackVisibleToPublic: true } }));
    mocks.findPublicEvaluationsByProject.mockResolvedValue([]);

    const details = await getPublicProjectBySlugService(slug, ANON);

    expect(details.evaluationsAccess.state).toBe("no_evaluations");
  });
});

describe("resultados publicados — ranking da landing", () => {
  it("devolve um ranking por evento publicado nos últimos 90 dias, até 10 eventos", async () => {
    mocks.findPublicEventRefs.mockResolvedValue([published(1)]);
    mocks.findPublicResultsByEvent.mockResolvedValue([
      resultRow(50, 1, { finalPercentage: 80, displayScore: 8 }),
      resultRow(51, 1, { finalPercentage: 95, displayScore: 9.5 }),
      resultRow(52, 1, { finalPercentage: null, displayScore: null, evaluationsCount: 0 }),
    ]);
    mocks.findPublicProjectsByIds.mockResolvedValue([
      { _id: OID(50), slug: "p50-aaaa1111", name: "Projeto 50", image: { url: "https://cdn/50.jpg" }, disciplineIds: [OID(70)] },
      { _id: OID(51), slug: "p51-aaaa1111", name: "Projeto 51", image: null, disciplineIds: [OID(99), OID(71), OID(70)] },
      { _id: OID(52), slug: "p52-aaaa1111", name: "Projeto 52", image: null },
    ]);
    mocks.findDisciplines.mockResolvedValue([{ _id: OID(70), name: "Robótica" }, { _id: OID(71), name: "IA" }]);

    const now = new Date("2026-11-01T12:00:00.000Z");
    const rankings = await getPublicProjectRankingService({ limit: 10 }, ANON, now);

    const call = mocks.findPublicEventRefs.mock.calls[0][0];
    const filter = call.filter;
    expect(filter.status).toEqual({ $in: ["closed", "completed"] });
    expect(filter["lifecycle.resultsPublishedAt"]).toEqual({ $gte: new Date("2026-08-03T12:00:00.000Z") });
    expect(filter["lifecycle.rankFrozenAt"]).toEqual({ $ne: null });
    expect(filter["settings.display.showProjects"]).toEqual({ $ne: false });
    expect(visibilitiesOf(filter)).toEqual(["public"]);
    expect(call.sort).toEqual({ "lifecycle.resultsPublishedAt": -1, _id: -1 });
    expect(call.limit).toBe(10);

    expect(rankings).toHaveLength(1);
    const [ranking] = rankings;
    expect(ranking.event).toMatchObject({
      slug: "evento-1-a48dd0dc",
      name: "Evento 1",
      projectsCount: 3,
      disciplinesCount: 2,
      publishedAt: T0.toISOString(),
    });
    expect(ranking.items.map((i) => [i.rank, i.id, i.avgGrade, i.maxScore, i.disciplines.map((d) => d.name)])).toEqual([
      [1, String(OID(51)), 9.5, 10, ["IA", "Robótica"]],
      [2, String(OID(50)), 8, 10, ["Robótica"]],
    ]);
  });

  it("só entram projetos públicos — resultado de projeto despublicado/sem slug fica fora", async () => {
    mocks.findPublicEventRefs.mockResolvedValue([published(1)]);
    mocks.findPublicResultsByEvent.mockResolvedValue([resultRow(50, 1), resultRow(99, 1, { finalPercentage: 99, displayScore: 9.9 })]);
    mocks.findPublicProjectsByIds.mockResolvedValue([{ _id: OID(50), slug: "p50-aaaa1111", name: "Projeto 50", image: null }]);

    const [ranking] = await getPublicProjectRankingService({ limit: 10 }, ANON);
    expect(ranking.items.map((i) => i.id)).toEqual([String(OID(50))]);
    // O 99 (retirado na emergência, conta no ranking oficial) não aparece, mas a posição do 50 segue a oficial.
    expect(ranking.items[0].rank).toBe(2);
  });

  it("resultado fora do universo oficial (ex.: projeto arquivado) não ocupa posição", async () => {
    mocks.findPublicEventRefs.mockResolvedValue([published(1)]);
    mocks.findPublicResultsByEvent.mockResolvedValue([resultRow(50, 1), resultRow(99, 1, { finalPercentage: 99, displayScore: 9.9 })]);
    mocks.findRankableProjects.mockResolvedValue([{ id: String(OID(50)), name: "Projeto 50", image: null }]);
    mocks.findPublicProjectsByIds.mockResolvedValue([{ _id: OID(50), slug: "p50-aaaa1111", name: "Projeto 50", image: null }]);

    const [ranking] = await getPublicProjectRankingService({ limit: 10 }, ANON);
    expect(ranking.items.map((i) => [i.id, i.rank])).toEqual([[String(OID(50)), 1]]);
  });

  it("evento sem nenhum projeto público fica fora da lista", async () => {
    mocks.findPublicEventRefs.mockResolvedValue([published(1), published(2)]);
    mocks.findPublicResultsByEvent.mockImplementation(async (eventId: unknown) =>
      String(eventId) === String(OID(1)) ? [resultRow(50, 1)] : [resultRow(60, 2)],
    );
    mocks.findPublicProjectsByIds.mockImplementation(async (ids: unknown[]) =>
      ids.map(String).includes(String(OID(50))) ? [{ _id: OID(50), slug: "p50-aaaa1111", name: "Projeto 50", image: null }] : [],
    );

    const rankings = await getPublicProjectRankingService({ limit: 10 }, ANON);
    expect(rankings.map((r) => r.event.slug)).toEqual(["evento-1-a48dd0dc"]);
  });
});
