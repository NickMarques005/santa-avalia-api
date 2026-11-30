import { Types } from "mongoose";
import { NotFoundError } from "@utils/errors";
import { accentInsensitiveRegex } from "@utils/helpers/search/accentInsensitiveRegex.helper";
import * as disciplineRepo from "@domains/disciplines/repositories/discipline.repository";
import {
  ListPublicEventProjectsQuery,
  ListPublicProjectsQuery,
  PublicEvaluationsAudience,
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
import { EVENT_FINISHED_STATUSES } from "@app-types/features/event/event.structure.types";
import {
  EvaluationVisibility,
  PublicProjectResult,
  PublicResultsGateEvent,
  buildPublicRanking,
  canSortPublicProjectsByGrade,
  isResultsFinal,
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
import { findEventManageActions, isEventEvaluationsManager } from "./publicEventPermissions.service";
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
import { ProjectResultRepository } from "@domains/evaluations/repositories/projectResult.repository";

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
  const resultsFinal = isResultsFinal(event);
  const feedbackVisibleToPublic = event.evaluation?.feedbackVisibleToPublic === true;
  const visibility = resolveEvaluationVisibility({
    resultsFinal,
    resultsPublic,
    feedbackVisibleToPublic,
    anonymous: event.evaluation?.anonymous === true,
    audience: await resolveEvaluationsAudience(row._id, event, viewer, { resultsFinal, resultsPublic, feedbackVisibleToPublic }),
  });

  const [result] = visibility.showResults ? await findPublicResultsByProjects([row._id]) : [];
  const evaluations = visibility.showEvaluations ? await loadVisibleEvaluations(row, visibility, result?.displayMaxScore) : [];
  const actions =
    visibility.access.audience === "manager" && viewer.uid && (!feedbackVisibleToPublic || visibility.access.preview)
      ? await findEventManageActions(event._id, viewer.uid)
      : null;
  const evaluationsAccess = {
    ...visibility.access,
    ...(visibility.showEvaluations && evaluations.length === 0 && { state: "no_evaluations" as const }),
    settingsEventId: actions?.canManageSettings && !feedbackVisibleToPublic ? String(event._id) : null,
    publishEventId: actions?.canPublish && visibility.access.preview ? String(event._id) : null,
  };

  return mapPublicProjectDetails(row, {
    canonicalSlug: row.slug,
    event: { slug: event.slug, name: event.name, avatarUrl: event.image?.url ?? null },
    disciplines,
    result: result ? toPublicProjectResult(result) : undefined,
    evaluations,
    evaluationsAccess,
  });
}

/**
 * Como o visitante vê as avaliações. Gestão (organizador / `canManageEvaluations` / admin) só é consultada quando o
 * resultado já é final; autor só quando publicado sem "Avaliações públicas" — e-mail VERIFICADO igual ao de um
 * integrante (os e-mails só são lidos nesse caso e nunca saem na resposta). Resposta de logado é `private, no-store`.
 */
async function resolveEvaluationsAudience(
  projectId: Types.ObjectId,
  event: PublicEventRefRow,
  viewer: PublicViewer,
  gate: { resultsFinal: boolean; resultsPublic: boolean; feedbackVisibleToPublic: boolean },
): Promise<PublicEvaluationsAudience> {
  if (!viewer.authenticated || !viewer.uid || !gate.resultsFinal) return "public";
  if (await isEventEvaluationsManager(event._id, viewer.uid)) return "manager";
  if (!gate.resultsPublic || gate.feedbackVisibleToPublic) return "public";
  if (viewer.emailVerified !== true || !viewer.email) return "public";
  return isProjectAuthorEmail(viewer.email, await findProjectGroupEmails(projectId)) ? "author" : "public";
}

/** Avaliações enviadas do projeto, já filtradas pela visibilidade resolvida. */
async function loadVisibleEvaluations(
  row: { _id: Types.ObjectId },
  visibility: EvaluationVisibility,
  maxScore: number | undefined,
) {
  const rows = await findPublicEvaluationsByProject(row._id);
  // Avaliador externo não é User: não entra na busca de perfis (o id dele nem é ObjectId de User).
  const memberIds = Array.from(new Set(rows.filter((evaluation) => !evaluation.externalName).map((evaluation) => evaluation.evaluatorId)));
  const people = visibility.showEvaluator ? await findPublicPeople(memberIds.map((id) => new Types.ObjectId(id))) : new Map();
  const evaluators = new Map<string, { name: string; avatarUrl: string | null }>([
    ...Array.from(people, ([id, person]) => [id, { name: person.name, avatarUrl: person.avatar ?? null }] as [string, { name: string; avatarUrl: string | null }]),
    ...rows
      .filter((evaluation) => evaluation.externalName)
      .map((evaluation) => [evaluation.evaluatorId, { name: `${evaluation.externalName} (externo)`, avatarUrl: null }] as [string, { name: string; avatarUrl: string | null }]),
  ]);

  return mapPublicEvaluations({ rows, evaluators, maxScore: maxScore ?? 10, visibility });
}

/** Cada evento fica no Top 10 da landing por 3 meses depois de publicar os resultados. */
export const RANKING_WINDOW_DAYS = 90;
/** Teto de eventos simultâneos no Top 10; passou disso, sai o publicado há mais tempo. */
export const RANKING_MAX_EVENTS = 10;

/**
 * Top N de projetos da landing, um ranking por evento: os listáveis com resultados PUBLICADOS nos últimos
 * `RANKING_WINDOW_DAYS` (encerrado ou concluído, congelado, `display.showProjects` ligado), do publicado mais
 * recente para o mais antigo. Lista vazia = o front esconde a seção. Só entram projetos públicos (publicados e com
 * slug) — o mesmo conjunto que a página pública mostra; evento sem nenhum deles fica de fora.
 */
export async function getPublicProjectRankingService(
  query: PublicProjectRankingQuery,
  viewer: PublicViewer,
  now: Date = new Date(),
): Promise<PublicProjectRanking[]> {
  const events = await findPublicEventRefs({
    filter: {
      ...buildProjectEventsFilter(viewer),
      status: { $in: EVENT_FINISHED_STATUSES },
      "lifecycle.resultsPublishedAt": { $gte: new Date(now.getTime() - RANKING_WINDOW_DAYS * 86_400_000) },
      "lifecycle.rankFrozenAt": { $ne: null },
    },
    sort: { "lifecycle.resultsPublishedAt": -1, _id: -1 },
    limit: RANKING_MAX_EVENTS,
  });

  const rankings = await Promise.all(events.map((event) => buildEventRanking(event, query.limit)));
  return rankings.filter((ranking) => ranking.items.length > 0);
}

async function buildEventRanking(event: PublicEventRefRow, limit: number): Promise<PublicProjectRanking> {
  // Mesmo universo do ranking oficial (painel/relatórios): inclui o retirado na emergência com nota, exclui
  // arquivado/excluído — as posições públicas batem com as oficiais (o helper só esconde quem não é público).
  const [allResults, rankable] = await Promise.all([
    findPublicResultsByEvent(event._id),
    ProjectResultRepository.findRankableProjects(String(event._id)),
  ]);
  const rankableIds = new Set(rankable.map((project) => project.id));
  const results = allResults.filter((result) => rankableIds.has(result.projectId));
  const projects = await findPublicProjectsByIds(
    results.map((result) => new Types.ObjectId(result.projectId)),
    PUBLIC_PROJECT_BASE_FILTER,
  );

  // Disciplinas: o card lista as do projeto; o header conta as distintas do evento.
  const disciplineIds = resolveDisplayFlags(event.display).showDisciplines
    ? Array.from(new Set(projects.flatMap((project) => (project.disciplineIds ?? []).map(String))))
    : [];
  const disciplineNames = new Map(
    disciplineIds.length > 0
      ? (await disciplineRepo.findDisciplines({ ids: disciplineIds, limit: disciplineIds.length })).map(
          (discipline) => [String(discipline._id), discipline.name] as const,
        )
      : [],
  );
  const projectDisciplines = (ids: Types.ObjectId[] = []) =>
    Array.from(new Set(ids.map(String)))
      .filter((id) => disciplineNames.has(id))
      .map((id) => ({ id, name: disciplineNames.get(id)! }));

  const items = buildPublicRanking(
    results,
    new Map(
      projects.map((project) => [
        String(project._id),
        {
          slug: project.slug,
          name: project.name,
          avatarUrl: project.image?.url ?? null,
          disciplines: projectDisciplines(project.disciplineIds),
        },
      ]),
    ),
    limit,
  );
  return {
    event: {
      slug: event.slug,
      name: event.name,
      avatarUrl: event.image?.url ?? null,
      projectsCount: projects.length,
      disciplinesCount: disciplineNames.size,
      publishedAt: new Date(event.resultsPublishedAt!).toISOString(),
    },
    items,
  };
}
