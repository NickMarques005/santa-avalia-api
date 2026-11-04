import { Types } from "mongoose";
import { NotFoundError } from "@utils/errors";
import { accentInsensitiveRegex } from "@utils/helpers/search/accentInsensitiveRegex.helper";
import * as disciplineRepo from "@domains/discipline/repositories/discipline.repository";
import {
  ListPublicEventProjectsQuery,
  ListPublicProjectsQuery,
  PublicProjectDetails,
  PublicProjectItem,
  PublicProjectRanking,
  PublicProjectRankingQuery,
  PublicProjectSort,
} from "../dtos/publicProject.dto";
import { PUBLIC_SLUG_PATTERN, PublicPage, buildPublicPage } from "../dtos/publicShared.dto";
import {
  mapPublicProjectDetails,
  mapPublicProjectItem,
} from "../helpers/publicProjectMapper.helper";
import { isProjectAuthorEmail } from "@domains/projects/helpers/projectAuthors.helper";
import {
  PublicProjectResult,
  PublicResultsGateEvent,
  buildPublicRanking,
  canSortPublicProjectsByGrade,
  isResultsPublic,
  mapPublicEvaluations,
  resolveEvaluationVisibility,
  toPublicProjectResult,
} from "../helpers/publicResults.helper";
import {
  PublicViewer,
  buildPublicEventFilter,
  resolveDisplayFlags,
} from "../helpers/publicVisibility.helper";
import {
  PublicEventRefRow,
  findPublicEventRefById,
  findPublicEventRefs,
  findPublicPeople,
} from "../repositories/publicEvent.repository";
import { PUBLIC_PROJECT_BASE_FILTER, buildPublicProjectFilter } from "../helpers/publicProjectQuery.helper";
import {
  findProjectGroupEmails,
  findPublicEvaluationsByProject,
  findPublicProjectsByIds,
  findPublicResultsByEvent,
  findPublicResultsByProjects,
} from "../repositories/publicResults.repository";
import {
  countPublicProjects,
  findPublicProjectBySlug,
  findPublicProjectsPage,
} from "../repositories/publicProject.repository";
import { resolvePublicEventBySlug } from "./publicEvent.service";

/** Mesma mensagem para inexistente, não publicado, evento escondido ou fora da regra de visibilidade. */
const PROJECT_NOT_FOUND = "Projeto não encontrado.";

/** Máximo de disciplinas exibidas no detalhe de um projeto (teto defensivo). */
const PROJECT_DISCIPLINES_LIMIT = 50;

/**
 * Listas de projetos devolvem a ordenação efetivamente aplicada em `meta.sort` e, quando há filtro por disciplina,
 * a disciplina filtrada em `meta.discipline` (`null` se o id não existir).
 */
export type PublicProjectPage = PublicPage<PublicProjectItem> & {
  sort: PublicProjectSort;
  discipline?: { id: string; name: string } | null;
};

/**
 * Ordenar por nota fora de um evento com resultados publicados revelaria a posição dos projetos (vazamento por
 * ordem). Só a lista de UM evento publicado ordena por nota (`event`); nas demais cai em `dateDesc` e
 * `meta.sort` informa o que foi aplicado.
 */
export function resolveAppliedProjectSort(sort: PublicProjectSort, event?: PublicResultsGateEvent | null): PublicProjectSort {
  const byGrade = sort === "gradeDesc" || sort === "gradeAsc";
  return byGrade && !canSortPublicProjectsByGrade(event) ? "dateDesc" : sort;
}

/** Nota por projeto, só dos projetos cujo evento liberou os resultados (os demais ficam fora do mapa ⇒ `null`). */
const loadPublishedResults = async (
  rows: { _id: Types.ObjectId; eventId: Types.ObjectId }[],
  isPublishedEvent: (eventId: string) => boolean,
): Promise<Map<string, PublicProjectResult>> => {
  const projectIds = rows.filter((row) => isPublishedEvent(String(row.eventId))).map((row) => row._id);
  const results = await findPublicResultsByProjects(projectIds);
  return new Map(results.map((result) => [result.projectId, toPublicProjectResult(result)]));
};

/** Filtro de eventos cujos projetos podem ser listados (visibilidade + `display.showProjects`). */
const buildProjectEventsFilter = (viewer: PublicViewer): Record<string, unknown> => ({
  ...buildPublicEventFilter({ viewer, mode: "list" }),
  "settings.display.showProjects": { $ne: false },
});

export async function listPublicProjectsService(
  query: ListPublicProjectsQuery,
  viewer: PublicViewer,
): Promise<PublicProjectPage> {
  const sort = resolveAppliedProjectSort(query.sort);
  const discipline = query.discipline ? await findDisciplineRef(query.discipline) : undefined;
  const emptyPage = (): PublicProjectPage => ({
    ...buildPublicPage<PublicProjectItem>([], 0, query.page, query.limit),
    sort,
    discipline,
  });

  const eventsFilter = buildProjectEventsFilter(viewer);
  if (query.events) eventsFilter.slug = { $in: query.events };
  // Evento que esconde as disciplinas não pode ser encontrado por elas.
  if (query.discipline) eventsFilter["settings.display.showDisciplines"] = { $ne: false };

  const events = await findPublicEventRefs({ filter: eventsFilter });
  if (events.length === 0) return emptyPage();

  // A busca também acha projetos pelo NOME do evento (resolvido aqui: o nome vive em outra coleção).
  const nameRegex = accentInsensitiveRegex(query.search);
  const searchEventIds = nameRegex
    ? events
        .filter((event) => new RegExp(nameRegex.$regex, nameRegex.$options).test(event.name))
        .map((event) => event._id)
    : [];

  const filter = buildPublicProjectFilter({
    eventIds: events.map((event) => event._id),
    search: query.search,
    searchEventIds,
    disciplineId: query.discipline ? new Types.ObjectId(query.discipline) : undefined,
  });

  const skip = (query.page - 1) * query.limit;
  const [rows, total] = await Promise.all([
    findPublicProjectsPage({ filter, sort, skip, limit: query.limit }),
    countPublicProjects(filter),
  ]);

  const eventById = new Map<string, PublicEventRefRow>(events.map((event) => [String(event._id), event]));
  const results = await loadPublishedResults(rows, (eventId) => isResultsPublic(eventById.get(eventId)));
  const items = rows.flatMap((row) => {
    const event = eventById.get(String(row.eventId));
    return event ? [mapPublicProjectItem(row, event, results.get(String(row._id)))] : [];
  });

  return { ...buildPublicPage(items, total, query.page, query.limit), sort, discipline };
}

const findDisciplineRef = async (id: string) => {
  const [found] = await disciplineRepo.findDisciplines({ ids: [id], limit: 1 });
  return found ? { id: String(found._id), name: found.name } : null;
};

/** Aba "Projetos" do detalhe do evento (o evento é resolvido por slug com a regra de acesso direto). */
export async function listPublicEventProjectsService(
  eventSlug: string,
  query: ListPublicEventProjectsQuery,
  viewer: PublicViewer,
): Promise<PublicProjectPage> {
  const event = await resolvePublicEventBySlug(eventSlug, viewer);
  const sort = resolveAppliedProjectSort(query.sort, event);

  // O organizador escondeu os projetos: lista vazia, sem revelar nada.
  if (!resolveDisplayFlags(event.display).showProjects) {
    return { ...buildPublicPage<PublicProjectItem>([], 0, query.page, query.limit), sort };
  }

  const filter = buildPublicProjectFilter({ eventIds: [event._id], search: query.search });
  const skip = (query.page - 1) * query.limit;
  const [rows, total] = await Promise.all([
    findPublicProjectsPage({ filter, sort, skip, limit: query.limit }),
    countPublicProjects(filter),
  ]);

  const results = await loadPublishedResults(rows, () => isResultsPublic(event));
  const items = rows.map((row) => mapPublicProjectItem(row, event, results.get(String(row._id))));
  return { ...buildPublicPage(items, total, query.page, query.limit), sort };
}

export async function getPublicProjectBySlugService(
  slug: string,
  viewer: PublicViewer,
): Promise<PublicProjectDetails> {
  if (!PUBLIC_SLUG_PATTERN.test(slug)) throw new NotFoundError(PROJECT_NOT_FOUND);

  const row = await findPublicProjectBySlug(slug);
  if (!row) throw new NotFoundError(PROJECT_NOT_FOUND);

  // O projeto só é público se o evento-pai também for (acesso direto: aceita `unlisted`).
  const event = await findPublicEventRefById(
    row.eventId,
    buildPublicEventFilter({ viewer, mode: "detail" }),
  );
  if (!event) throw new NotFoundError(PROJECT_NOT_FOUND);

  const display = resolveDisplayFlags(event.display);
  if (!display.showProjects) throw new NotFoundError(PROJECT_NOT_FOUND);

  const disciplineIds: Types.ObjectId[] = row.disciplineIds ?? [];
  const disciplines =
    display.showDisciplines && disciplineIds.length > 0
      ? await disciplineRepo.findDisciplines({
          ids: disciplineIds.map(String),
          limit: PROJECT_DISCIPLINES_LIMIT,
        })
      : [];

  const resultsPublic = isResultsPublic(event);
  const [result] = resultsPublic ? await findPublicResultsByProjects([row._id]) : [];
  const evaluations = resultsPublic ? await loadVisibleEvaluations(row, event, viewer, result?.displayMaxScore) : [];

  return mapPublicProjectDetails(row, {
    canonicalSlug: row.slug,
    event: { slug: event.slug, name: event.name, avatarUrl: event.image?.url ?? null },
    disciplines,
    result: result ? toPublicProjectResult(result) : undefined,
    evaluations,
  });
}

/**
 * Avaliações do projeto que o visitante PODE ver (resultados já publicados). Com `feedbackVisibleToPublic` qualquer um;
 * senão só o autor logado — e-mail VERIFICADO igual ao de um integrante do grupo (os e-mails só são lidos nesse
 * caso e nunca saem na resposta). Anonimato do avaliador vale para todos. Resposta de logado é `private, no-store`.
 */
async function loadVisibleEvaluations(
  row: { _id: Types.ObjectId },
  event: PublicEventRefRow,
  viewer: PublicViewer,
  maxScore: number | undefined,
) {
  const feedbackVisibleToPublic = event.evaluation?.feedbackVisibleToPublic === true;
  const canBeAuthor = viewer.authenticated && viewer.emailVerified === true && Boolean(viewer.email);
  const viewerIsAuthor =
    !feedbackVisibleToPublic && canBeAuthor
      ? isProjectAuthorEmail(viewer.email, await findProjectGroupEmails(row._id))
      : false;

  const visibility = resolveEvaluationVisibility({
    resultsPublic: true,
    feedbackVisibleToPublic,
    anonymous: event.evaluation?.anonymous === true,
    viewerIsAuthor,
  });
  if (!visibility.showEvaluations) return [];

  const rows = await findPublicEvaluationsByProject(row._id);
  const people = visibility.showEvaluator
    ? await findPublicPeople(Array.from(new Set(rows.map((evaluation) => evaluation.evaluatorId))).map((id) => new Types.ObjectId(id)))
    : new Map();
  const evaluators = new Map(
    Array.from(people, ([id, person]) => [id, { name: person.name, avatarUrl: person.avatar ?? null }] as const),
  );

  return mapPublicEvaluations({ rows, evaluators, maxScore: maxScore ?? 10, visibility });
}

/**
 * Top N de projetos da landing: o ranking do evento listável mais recente com resultados PUBLICADOS (encerrado,
 * congelado, `display.showProjects` ligado). Sem nenhum, devolve vazio e `event: null` (o front esconde a seção).
 * Só entram projetos públicos (publicados e com slug) — o mesmo conjunto que a página pública mostra.
 */
export async function getPublicProjectRankingService(
  query: PublicProjectRankingQuery,
  viewer: PublicViewer,
): Promise<PublicProjectRanking> {
  const [event] = await findPublicEventRefs({
    filter: {
      ...buildProjectEventsFilter(viewer),
      status: "completed",
      "lifecycle.resultsPublishedAt": { $ne: null },
      "lifecycle.rankFrozenAt": { $ne: null },
    },
    limit: 1,
  });
  if (!event) return { event: null, items: [] };

  const results = await findPublicResultsByEvent(event._id);
  const projects = await findPublicProjectsByIds(
    results.map((result) => new Types.ObjectId(result.projectId)),
    PUBLIC_PROJECT_BASE_FILTER,
  );
  const items = buildPublicRanking(
    results,
    new Map(
      projects.map((project) => [
        String(project._id),
        { slug: project.slug, name: project.name, avatarUrl: project.image?.url ?? null },
      ]),
    ),
    query.limit,
  );
  return { event: { slug: event.slug, name: event.name }, items };
}
