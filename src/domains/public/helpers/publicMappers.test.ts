import { Types } from "mongoose";
import { describe, expect, it } from "vitest";
import {
  PublicEventDetailRow,
  PublicEventListRow,
  PublicPersonRow,
} from "../repositories/publicEvent.repository";
import {
  PublicProjectDetailRow,
  PublicProjectRow,
} from "../repositories/publicProject.repository";
import {
  PUBLIC_MEMBER_PREVIEW_LIMIT,
  mapPublicEventDetails,
  mapPublicEventItem,
  mapPublicPeriod,
  resolvePublicEndDate,
  resolvePublicExtension,
} from "./publicEventMapper.helper";
import { mapPublicProjectDetails, mapPublicProjectItem } from "./publicProjectMapper.helper";

// Os mappers montam a saída campo a campo. Estes testes injetam campos internos/sensíveis nas
// linhas (como se uma projeção futura os deixasse passar) e provam que NADA disso chega à resposta.

const OID = (n: number) => new Types.ObjectId(n.toString(16).padStart(24, "0"));
const SENSITIVE = [
  "joao@escola.com",
  "RA-123456",
  "firebase-uid-secreto",
  "avatar-image-id",
  "settings-roles",
  "lastTransitionError",
  "createdBy-secreto",
];
const expectNoSensitive = (output: unknown) => {
  const json = JSON.stringify(output);
  for (const secret of SENSITIVE) expect(json).not.toContain(secret);
};

const eventRow = (overrides: Partial<PublicEventListRow> = {}): PublicEventListRow => ({
  _id: OID(1),
  slug: "semana-da-engenharia-a48dd0dc",
  name: "Semana da Engenharia",
  shortDescription: "Resumo",
  image: { url: "https://cdn.exemplo/evento.jpg" },
  status: "upcoming",
  effectiveStartAt: new Date("2026-11-10T12:00:00.000Z"),
  effectiveEndAt: new Date("2026-11-12T22:00:00.000Z"),
  extendedEndAt: null,
  location: { name: "Bloco A" },
  memberCount: 12,
  display: undefined,
  ...overrides,
});

describe("resolvePublicEndDate", () => {
  it("usa o fim original quando não há prorrogação", () => {
    expect(resolvePublicEndDate(eventRow())).toBe("2026-11-12T22:00:00.000Z");
  });

  it("usa a prorrogação quando posterior ao fim original", () => {
    const row = eventRow({ extendedEndAt: new Date("2026-11-13T22:00:00.000Z") });
    expect(resolvePublicEndDate(row)).toBe("2026-11-13T22:00:00.000Z");
  });

  it("ignora prorrogação anterior ao fim original e aceita fim ausente", () => {
    expect(resolvePublicEndDate(eventRow({ extendedEndAt: new Date("2026-11-11T00:00:00.000Z") }))).toBe(
      "2026-11-12T22:00:00.000Z",
    );
    expect(resolvePublicEndDate(eventRow({ effectiveEndAt: null }))).toBeNull();
  });
});

describe("mapPublicEventItem", () => {
  it("expõe só o contrato público, com datas em ISO", () => {
    const item = mapPublicEventItem(eventRow(), 5);
    expect(item).toEqual({
      id: String(OID(1)),
      slug: "semana-da-engenharia-a48dd0dc",
      name: "Semana da Engenharia",
      shortDescription: "Resumo",
      imageUrl: "https://cdn.exemplo/evento.jpg",
      status: "upcoming",
      startDate: "2026-11-10T12:00:00.000Z",
      endDate: "2026-11-12T22:00:00.000Z",
      locationName: "Bloco A",
      memberCount: 12,
      projectCount: 5,
    });
  });

  it("não vaza campos internos que escapem da projeção", () => {
    const dirty = {
      ...eventRow(),
      settings: { roles: "settings-roles" },
      memberIds: [OID(9)],
      lifecycle: { lastTransitionError: "lastTransitionError" },
      createdBy: "createdBy-secreto",
    } as PublicEventListRow;
    expectNoSensitive(mapPublicEventItem(dirty, 0));
    expect(Object.keys(mapPublicEventItem(dirty, 0)).sort()).toEqual(
      [
        "endDate", "id", "imageUrl", "locationName", "memberCount", "name",
        "projectCount", "shortDescription", "slug", "startDate", "status",
      ].sort(),
    );
  });

  it("projetos escondidos pelo organizador não vazam nem pela contagem", () => {
    const row = eventRow({ display: { showProjects: false } });
    expect(mapPublicEventItem(row, 7).projectCount).toBe(0);
  });

  it("campos ausentes viram null (nunca undefined)", () => {
    const item = mapPublicEventItem(
      eventRow({ shortDescription: undefined, image: undefined, location: undefined, effectiveStartAt: null }),
      0,
    );
    expect(item.shortDescription).toBeNull();
    expect(item.imageUrl).toBeNull();
    expect(item.locationName).toBeNull();
    expect(item.startDate).toBeNull();
  });
});

describe("mapPublicPeriod", () => {
  it("monta o período sem _id de subdocumento nem campos extras", () => {
    const period = mapPublicPeriod({
      id: "p1",
      startDate: "2026-11-10",
      endDate: null,
      timezone: "America/Sao_Paulo",
      slots: [
        {
          _id: "slot-oid-interno",
          id: "s1",
          recurrence: "single",
          date: "2026-11-10",
          startTime: "08:00",
          endTime: "10:00",
          meta: { title: "Abertura", location: "Auditório", isVirtual: false, internalNote: "x" },
        },
      ],
    } as never);

    const json = JSON.stringify(period);
    expect(json).not.toContain("slot-oid-interno");
    expect(json).not.toContain("internalNote");
    expect(period?.slots[0]).toMatchObject({ id: "s1", recurrence: "single", date: "2026-11-10" });
    expect(period?.endDate).toBeNull();
  });

  it("devolve null sem período", () => {
    expect(mapPublicPeriod(undefined)).toBeNull();
  });
});

describe("mapPublicEventDetails", () => {
  const person = (n: number, name: string): PublicPersonRow => ({
    _id: OID(n),
    name,
    username: `user${n}`,
    avatar: `https://cdn.exemplo/${n}.jpg`,
  });
  const people = new Map<string, PublicPersonRow>(
    [person(10, "Ana"), person(11, "Bia"), person(12, "Caio")].map((p) => [String(p._id), p]),
  );

  const detailRow = (overrides: Partial<PublicEventDetailRow> = {}): PublicEventDetailRow => ({
    ...eventRow(),
    description: "Descrição longa",
    period: undefined,
    location: { name: "Bloco A", address: "Rua 1", latitude: -23.5, longitude: -46.6 },
    organizerIds: [OID(10)],
    memberPreviewIds: [OID(10), OID(11), OID(12), OID(99) /* usuário apagado */],
    ...overrides,
  });
  const ctx = { canonicalSlug: "slug-vigente-a48dd0dc", projectCount: 3, disciplineCount: 4, people };

  it("organizadores primeiro, sem duplicar, e ignora usuário que não existe mais", () => {
    const details = mapPublicEventDetails(detailRow(), ctx);
    expect(details.organizers.map((p) => p.name)).toEqual(["Ana"]);
    expect(details.members.map((p) => p.name)).toEqual(["Ana", "Bia", "Caio"]);
    expect(details.canonicalSlug).toBe("slug-vigente-a48dd0dc");
    expect(details.disciplineCount).toBe(4);
    expect(details.tags).toEqual([]);
  });

  it("results: só publicado quando o evento encerrou, congelou e o organizador liberou", () => {
    const at = new Date("2026-10-10T12:00:00.000Z");
    expect(mapPublicEventDetails(detailRow(), ctx).results).toEqual({ published: false, publishedAt: null });
    expect(
      mapPublicEventDetails(detailRow({ status: "completed", resultsPublishedAt: at, rankFrozenAt: at }), ctx).results,
    ).toEqual({ published: true, publishedAt: "2026-10-10T12:00:00.000Z" });
    // publicado mas o evento voltou a "não encerrado" (dado inconsistente) ⇒ fechado
    expect(
      mapPublicEventDetails(detailRow({ status: "in_progress", resultsPublishedAt: at, rankFrozenAt: at }), ctx).results,
    ).toEqual({ published: false, publishedAt: null });
  });

  it("pessoa exposta = id, nome, username e avatar — nunca e-mail, uid ou papel", () => {
    const dirty = new Map(people);
    dirty.set(String(OID(10)), {
      ...person(10, "Ana"),
      email: "joao@escola.com",
      uid: "firebase-uid-secreto",
    } as PublicPersonRow);
    const details = mapPublicEventDetails(detailRow(), { ...ctx, people: dirty });
    expectNoSensitive(details);
    expect(Object.keys(details.organizers[0]).sort()).toEqual(["avatarUrl", "id", "name", "username"]);
  });

  it("display.showMembers=false esconde organizadores e membros", () => {
    const details = mapPublicEventDetails(detailRow({ display: { showMembers: false } }), ctx);
    expect(details.organizers).toEqual([]);
    expect(details.members).toEqual([]);
    expect(details.display.showMembers).toBe(false);
  });

  it("display.showDisciplines=false zera a contagem de disciplinas", () => {
    const details = mapPublicEventDetails(detailRow({ display: { showDisciplines: false } }), ctx);
    expect(details.disciplineCount).toBe(0);
  });

  it("limita a prévia de membros", () => {
    const many = Array.from({ length: 20 }, (_, i) => OID(100 + i));
    const manyPeople = new Map(
      many.map((id, i) => [String(id), { _id: id, name: `M${i}`, username: null, avatar: "" } as PublicPersonRow]),
    );
    const details = mapPublicEventDetails(detailRow({ organizerIds: [], memberPreviewIds: many }), {
      ...ctx,
      people: manyPeople,
    });
    expect(details.members).toHaveLength(PUBLIC_MEMBER_PREVIEW_LIMIT);
  });
});

/* ───────────────────────── Projetos ───────────────────────── */

const projectRow = (overrides: Partial<PublicProjectDetailRow> = {}): PublicProjectDetailRow => ({
  _id: OID(50),
  slug: "horta-inteligente-b1c2d3e4",
  name: "Horta Inteligente",
  description: "Sensores de umidade",
  image: { url: "https://cdn.exemplo/projeto.jpg" },
  eventId: OID(1),
  createdAt: new Date("2026-10-01T10:00:00.000Z"),
  groupMembers: [
    { id: "m1", name: "Lia", avatar: "https://cdn.exemplo/lia.jpg", isLeader: true },
    { id: "m2", name: "Davi", avatar: "", isLeader: false },
    { name: "Sem id" },
  ],
  disciplineIds: [OID(70)],
  ...overrides,
});

describe("mapPublicProjectItem", () => {
  it("expõe só o contrato público; nota, contagem e escala ficam null sem resultados publicados", () => {
    const item = mapPublicProjectItem(projectRow() as PublicProjectRow, {
      slug: "semana-da-engenharia-a48dd0dc",
      name: "Semana da Engenharia",
    });
    expect(item).toEqual({
      id: String(OID(50)),
      slug: "horta-inteligente-b1c2d3e4",
      name: "Horta Inteligente",
      description: "Sensores de umidade",
      avatarUrl: "https://cdn.exemplo/projeto.jpg",
      eventSlug: "semana-da-engenharia-a48dd0dc",
      eventName: "Semana da Engenharia",
      createdAt: "2026-10-01T10:00:00.000Z",
      avgGrade: null,
      evaluationsCount: null,
      maxScore: null,
    });
  });

  it("com resultado publicado expõe nota, contagem e escala", () => {
    const item = mapPublicProjectItem(
      projectRow() as PublicProjectRow,
      { slug: "e", name: "E" },
      { avgGrade: 8.75, evaluationsCount: 4, maxScore: 10 },
    );
    expect(item).toMatchObject({ avgGrade: 8.75, evaluationsCount: 4, maxScore: 10 });
  });

  it("não vaza nota, formulários nem avaliações que escapem da projeção", () => {
    const dirty = {
      ...projectRow(),
      totalGrade: 9.7,
      formIds: [OID(1)],
      evaluationIds: [OID(2)],
      createdBy: "createdBy-secreto",
    } as PublicProjectRow;
    const json = JSON.stringify(mapPublicProjectItem(dirty, { slug: "e", name: "E" }));
    expect(json).not.toContain("9.7");
    expect(json).not.toContain("formIds");
    expect(json).not.toContain("evaluationIds");
    expectNoSensitive(JSON.parse(json));
  });
});

describe("mapPublicProjectDetails", () => {
  const ctx = {
    evaluationsAccess: {
      state: "event_not_finished" as const,
      audience: "public" as const,
      preview: false,
      feedbackPublic: false,
      evaluatorsAnonymous: false,
    },
    canonicalSlug: "horta-inteligente-b1c2d3e4",
    event: { slug: "semana-da-engenharia-a48dd0dc", name: "Semana da Engenharia", avatarUrl: null },
    disciplines: [{ _id: OID(70), name: "Eletrônica", description: "", image: { url: "https://cdn.exemplo/d.jpg" } }],
  };

  it("integrante expõe só id, nome, avatar e líder — nunca e-mail, RA ou id de imagem", () => {
    const dirty = projectRow({
      groupMembers: [
        {
          id: "m1",
          name: "Lia",
          avatar: "https://cdn.exemplo/lia.jpg",
          isLeader: true,
          email: "joao@escola.com",
          ra: "RA-123456",
          avatarId: "avatar-image-id",
        } as never,
      ],
    });
    const details = mapPublicProjectDetails(dirty, ctx);
    expectNoSensitive(details);
    expect(Object.keys(details.groupMembers[0]).sort()).toEqual(["avatarUrl", "id", "isLeader", "name"]);
    expect(details.groupMembers[0]).toMatchObject({ name: "Lia", isLeader: true });
  });

  it("gera id estável para integrante sem id e trata avatar vazio como null", () => {
    const details = mapPublicProjectDetails(projectRow(), ctx);
    expect(details.groupMembers[2].id).toBe(`${OID(50)}-2`);
    expect(details.groupMembers[1].avatarUrl).toBeNull();
    expect(details.groupMembers[2].isLeader).toBe(false);
  });

  it("avaliações públicas ficam vazias (gate de resultados fechado) e o canonicalSlug vem do contexto", () => {
    const details = mapPublicProjectDetails(projectRow(), ctx);
    expect(details.evaluations).toEqual([]);
    expect(details.avgGrade).toBeNull();
    expect(details.canonicalSlug).toBe("horta-inteligente-b1c2d3e4");
    expect(details.disciplines).toEqual([
      { id: String(OID(70)), name: "Eletrônica", description: null, avatarUrl: "https://cdn.exemplo/d.jpg" },
    ]);
    expect(details.event).toEqual({
      slug: "semana-da-engenharia-a48dd0dc",
      name: "Semana da Engenharia",
      avatarUrl: null,
    });
  });
});

describe("resolvePublicExtension", () => {
  const original = new Date("2026-10-14T02:00:00.000Z"); // 13/10 23:00 em São Paulo

  it("sem prorrogação (ou prorrogação não posterior) devolve null", () => {
    expect(resolvePublicExtension({ effectiveEndAt: original, extendedEndAt: null })).toBeNull();
    expect(resolvePublicExtension({ effectiveEndAt: original, extendedEndAt: original })).toBeNull();
  });

  it("lista os dias do fuso do evento depois do fim original até o novo fim", () => {
    const extended = new Date("2026-10-16T20:00:00.000Z"); // 16/10 17:00 em São Paulo
    expect(resolvePublicExtension({ effectiveEndAt: original, extendedEndAt: extended })).toEqual({
      previousEndAt: original.toISOString(),
      newEndAt: extended.toISOString(),
      days: ["2026-10-14", "2026-10-15", "2026-10-16"],
    });
  });

  it("prorrogar só algumas horas no mesmo dia não cria dia novo", () => {
    const extended = new Date("2026-10-14T02:30:00.000Z");
    expect(resolvePublicExtension({ effectiveEndAt: original, extendedEndAt: extended })?.days).toEqual([]);
  });
});
