import { PublicSearchQuery, PublicSearchResult, PUBLIC_SEARCH_MIN_CHARS } from "../dtos/publicSearch.dto";
import { PublicViewer } from "../helpers/publicVisibility.helper";
import { listPublicEventsService } from "./publicEvent.service";
import { listPublicProjectsService } from "./publicProject.service";

/**
 * Busca do header (visitante): só o que a área pública já mostra. Reusa as listagens públicas, então visibilidade,
 * `display.showProjects` e a regra de notas (resultados publicados) vêm da mesma fonte — nada é reimplementado aqui.
 */
export async function searchPublicService(
  { q, limit }: PublicSearchQuery,
  viewer: PublicViewer,
): Promise<PublicSearchResult> {
  if (q.length < PUBLIC_SEARCH_MIN_CHARS) return { events: [], projects: [] };

  const [events, projects] = await Promise.all([
    listPublicEventsService({ page: 1, limit, search: q, status: "all", sort: "eventDate" }, viewer),
    listPublicProjectsService({ page: 1, limit, search: q, events: undefined, sort: "dateDesc" }, viewer),
  ]);
  return { events: events.items, projects: projects.items };
}
