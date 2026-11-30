import { Types } from "mongoose";
import { NotFoundError } from "@utils/errors";
import { accentInsensitiveRegex } from "@utils/helpers/search/accentInsensitiveRegex.helper";
import * as disciplineRepo from "@domains/discipline/repositories/discipline.repository";
import {
  ListPublicEventCollaboratorsQuery,
  ListPublicEventDisciplinesQuery,
  ListPublicEventOptionsQuery,
  ListPublicEventsQuery,
  PublicDisciplineItem,
  PublicEventDetails,
  PublicEventHeroItem,
  PublicEventItem,
  PublicEventOption,
  PublicLiveEventItem,
  PublicEventsLanding,
  PublicPerson,
} from "../dtos/publicEvent.dto";
import { PUBLIC_SLUG_PATTERN, PublicPage, buildPublicPage } from "../dtos/publicShared.dto";
import {
  mapPublicDiscipline,
  mapPublicEventDetails,
  mapPublicEventItem,
  mapPublicEventOption,
  mapPublicPerson,
  mapPublicProjectPreview,
} from "../helpers/publicEventMapper.helper";
import {
  PublicViewer,
  buildPublicEventFilter,
  resolveDisplayFlags,
} from "../helpers/publicVisibility.helper";
import {
  PublicEventDetailRow,
  PublicEventListRow,
  countPublicEvents,
  findPublicEventBySlug,
  findPublicEventPersonIds,
  findPublicEventRefs,
  findPublicEventsPage,
  findPublicPeople,
} from "../repositories/publicEvent.repository";
import {
  countPublicProjectsByEventIds,
  findEventIdsWithPublicProjects,
  findPublicProjectPreviewsByEventIds,
} from "../repositories/publicProject.repository";

/** Mensagem única para "não existe", "rascunho", "privado", "arquivado"...: não revela que o evento existe. */
const EVENT_NOT_FOUND = "Evento não encontrado.";

/** Tamanhos dos recortes da landing (`/eventos`): hero, carrossel de próximos e grid de recentes. */
const LANDING_IN_PROGRESS_LIMIT = 10;
const LANDING_UPCOMING_LIMIT = 12;
const LANDING_RECENT_LIMIT = 16;

/** Botão "Em andamento" do header: quantos eventos e quantos projetos de prévia por evento. */
const LIVE_EVENTS_LIMIT = 10;
const LIVE_PROJECTS_PREVIEW_LIMIT = 4;

/**
 * Resolve o evento pelo slug aplicando a visibilidade do visitante. Aceita slug antigo
 * (`slugHistorico`): `row.slug` é sempre o vigente, então o chamador usa `row.slug` como
 * `canonicalSlug` e o front troca a URL.
 * Exportado para o service de projetos (aba "Projetos" do evento).
 */
export async function resolvePublicEventBySlug(
  slug: string,
  viewer: PublicViewer,
): Promise<PublicEventDetailRow> {
  // Formato impossível de existir → 404 direto, sem ir ao banco.
  if (!PUBLIC_SLUG_PATTERN.test(slug)) throw new NotFoundError(EVENT_NOT_FOUND);

  const row = await findPublicEventBySlug(slug, buildPublicEventFilter({ viewer, mode: "detail" }));
  if (!row) throw new NotFoundError(EVENT_NOT_FOUND);
  return row;
}

/** `projectCount` de uma lista de eventos numa única agregação (nunca `Event.projectIds`). */
async function mapWithProjectCounts(rows: PublicEventListRow[]): Promise<PublicEventItem[]> {
  const counts = await countPublicProjectsByEventIds(rows.map((row) => row._id));
  return rows.map((row) => mapPublicEventItem(row, counts.get(String(row._id)) ?? 0));
}

export async function listPublicEventsService(
  query: ListPublicEventsQuery,
  viewer: PublicViewer,
): Promise<PublicPage<PublicEventItem>> {
  const filter = buildPublicEventFilter({
    viewer,
    mode: "list",
    statuses: query.status === "all" ? undefined : [query.status],
  });

  const searchRegex = accentInsensitiveRegex(query.search);
  if (searchRegex) filter.$or = [{ name: searchRegex }, { "location.name": searchRegex }];

  const skip = (query.page - 1) * query.limit;
  const [rows, total] = await Promise.all([
    findPublicEventsPage({ filter, sort: query.sort, skip, limit: query.limit }),
    countPublicEvents(filter),
  ]);

  const items = await mapWithProjectCounts(rows);
  return buildPublicPage(items, total, query.page, query.limit);
}

/** Landing de `/eventos`: hero (em andamento), carrossel (próximos) e grid (recentes) numa chamada só. */
export async function getPublicEventsLandingService(
  viewer: PublicViewer,
): Promise<PublicEventsLanding> {
  const fetchSlice = (
    status: "in_progress" | "upcoming" | "completed",
    sort: "eventDate" | "dateDesc",
    limit: number,
  ) =>
    findPublicEventsPage({
      filter: buildPublicEventFilter({ viewer, mode: "list", statuses: [status] }),
      sort,
      skip: 0,
      limit,
    });

  const [inProgress, upcoming, recent] = await Promise.all([
    fetchSlice("in_progress", "eventDate", LANDING_IN_PROGRESS_LIMIT),
    fetchSlice("upcoming", "eventDate", LANDING_UPCOMING_LIMIT),
    fetchSlice("completed", "dateDesc", LANDING_RECENT_LIMIT),
  ]);

  // Uma agregação de contagem para os três recortes.
  const all = [...inProgress, ...upcoming, ...recent];
  const counts = await countPublicProjectsByEventIds(all.map((row) => row._id));
  const toItems = (rows: PublicEventListRow[]) =>
    rows.map((row) => mapPublicEventItem(row, counts.get(String(row._id)) ?? 0));

  // Avatares do hero (em andamento + a caminho): só de quem mostra membros, numa consulta só para todos os cards.
  const previewIdsOf = (row: PublicEventListRow) =>
    resolveDisplayFlags(row.display).showMembers ? (row.memberPreviewIds ?? []) : [];
  const people = await findPublicPeople([...inProgress, ...upcoming].flatMap(previewIdsOf));
  const toHeroItems = (rows: PublicEventListRow[]): PublicEventHeroItem[] =>
    toItems(rows).map((item, i) => ({
      ...item,
      memberPreview: previewIdsOf(rows[i]).flatMap((id) => {
        const person = people.get(String(id));
        return person ? [mapPublicPerson(person)] : [];
      }),
    }));

  return {
    inProgress: toHeroItems(inProgress),
    upcoming: toHeroItems(upcoming),
    recent: toItems(recent),
  };
}

/**
 * Eventos em andamento visíveis ao visitante, com prévia de projetos. Endpoint próprio (e não a
 * landing) porque o header chama isto em toda página — não pode carregar próximos/recentes.
 */
export async function listPublicLiveEventsService(viewer: PublicViewer): Promise<PublicLiveEventItem[]> {
  const rows = await findPublicEventsPage({
    filter: buildPublicEventFilter({ viewer, mode: "list", statuses: ["in_progress"] }),
    sort: "eventDate",
    skip: 0,
    limit: LIVE_EVENTS_LIMIT,
  });
  if (rows.length === 0) return [];

  const ids = rows.map((row) => row._id);
  const [counts, previews] = await Promise.all([
    countPublicProjectsByEventIds(ids),
    findPublicProjectPreviewsByEventIds(ids, LIVE_PROJECTS_PREVIEW_LIMIT),
  ]);

  return rows.map((row) => {
    const showProjects = resolveDisplayFlags(row.display).showProjects;
    return {
      ...mapPublicEventItem(row, counts.get(String(row._id)) ?? 0),
      projectsPreview: showProjects
        ? (previews.get(String(row._id)) ?? []).map(mapPublicProjectPreview)
        : [],
    };
  });
}

/** Opções do combobox de eventos (filtro de projetos): só eventos que têm projeto público visível. */
export async function listPublicEventOptionsService(
  query: ListPublicEventOptionsQuery,
  viewer: PublicViewer,
): Promise<PublicPage<PublicEventOption>> {
  const eventIdsWithProjects = await findEventIdsWithPublicProjects();

  const filter: Record<string, unknown> = {
    ...buildPublicEventFilter({ viewer, mode: "list" }),
    _id: { $in: eventIdsWithProjects },
    "settings.display.showProjects": { $ne: false },
  };
  const nameRegex = accentInsensitiveRegex(query.search);
  if (nameRegex) filter.name = nameRegex;

  const skip = (query.page - 1) * query.limit;
  const [rows, total] = await Promise.all([
    findPublicEventRefs({ filter, skip, limit: query.limit }),
    countPublicEvents(filter),
  ]);

  return buildPublicPage(rows.map(mapPublicEventOption), total, query.page, query.limit);
}

export async function getPublicEventBySlugService(
  slug: string,
  viewer: PublicViewer,
): Promise<PublicEventDetails> {
  const row = await resolvePublicEventBySlug(slug, viewer);
  const display = resolveDisplayFlags(row.display);
  const eventId = String(row._id);

  const personIds: Types.ObjectId[] = display.showMembers
    ? [...(row.organizerIds ?? []), ...(row.memberPreviewIds ?? [])]
    : [];

  const [people, projectCounts, disciplineCount] = await Promise.all([
    findPublicPeople(personIds),
    countPublicProjectsByEventIds([row._id]),
    display.showDisciplines ? disciplineRepo.countDisciplines({ eventId }) : Promise.resolve(0),
  ]);

  return mapPublicEventDetails(row, {
    canonicalSlug: row.slug,
    projectCount: projectCounts.get(eventId) ?? 0,
    disciplineCount,
    people,
  });
}

/** Colaboradores do evento (organizadores primeiro), paginados. Vazio quando o organizador escondeu os membros. */
export async function listPublicEventCollaboratorsService(
  slug: string,
  query: ListPublicEventCollaboratorsQuery,
  viewer: PublicViewer,
): Promise<PublicPage<PublicPerson>> {
  const row = await resolvePublicEventBySlug(slug, viewer);
  if (!resolveDisplayFlags(row.display).showMembers) return buildPublicPage([], 0, query.page, query.limit);

  const ids = await findPublicEventPersonIds(row._id);
  const skip = (query.page - 1) * query.limit;
  const pageIds = ids.slice(skip, skip + query.limit);
  const people = await findPublicPeople(pageIds);

  const items = pageIds.flatMap((id) => {
    const person = people.get(String(id));
    return person ? [mapPublicPerson(person)] : [];
  });
  return buildPublicPage(items, ids.length, query.page, query.limit);
}

export async function listPublicEventDisciplinesService(
  slug: string,
  query: ListPublicEventDisciplinesQuery,
  viewer: PublicViewer,
): Promise<PublicPage<PublicDisciplineItem>> {
  const row = await resolvePublicEventBySlug(slug, viewer);

  // O organizador escondeu as disciplinas: lista vazia, sem revelar nada.
  if (!resolveDisplayFlags(row.display).showDisciplines) {
    return buildPublicPage([], 0, query.page, query.limit);
  }

  const eventId = String(row._id);
  const skip = (query.page - 1) * query.limit;
  const [disciplines, total] = await Promise.all([
    disciplineRepo.findDisciplines({ eventId, skip, limit: query.limit }),
    disciplineRepo.countDisciplines({ eventId }),
  ]);

  const items = disciplines.map((discipline) =>
    mapPublicDiscipline({
      id: String(discipline._id),
      name: discipline.name,
      description: discipline.description,
      avatarUrl: discipline.image?.url,
    }),
  );
  return buildPublicPage(items, total, query.page, query.limit);
}
