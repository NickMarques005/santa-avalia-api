import { Discipline, DisciplineWithComputed } from "@app-types/features/discipline/discipline.types";
import { DisciplineRepository } from "../repositories/discipline.repository";
import { NotFoundError } from "@utils/errors";
import { getRecentActivityForResource } from "@domains/activities/services/eventActivity.service";
import { EventActivityLogEntry } from "@app-types/features/activity/activity.types";
import { DisciplineAcademicResponsibleFilterValue, DisciplineLinkageFilterValue, DisciplineTypeFilterValue } from "../helpers/parseQuery";
import { computeDisciplineFields, fmt } from "./discipline.shared";

type ListOpts = {
  search?: string;
  eventId?: string | null;
  page?: number;
  limit?: number;
  type?: DisciplineTypeFilterValue;
  linkage?: DisciplineLinkageFilterValue;
  academicResponsible?: DisciplineAcademicResponsibleFilterValue;
  sort?: string;
  ids?: string[] | null;
};

type ListResult = {
  items: DisciplineWithComputed[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
};

/** Compara pelo campo de sort canônico — mesmo critério usado no path direto do banco. */
const compareDisciplinesBySort = (
  a: { name: string; createdAt?: unknown },
  b: { name: string; createdAt?: unknown },
  sort?: string,
): number => {
  switch (sort) {
    case "nameDesc":
      return b.name.localeCompare(a.name);
    case "dateAsc":
      return new Date(a.createdAt as any).getTime() - new Date(b.createdAt as any).getTime();
    case "dateDesc":
      return new Date(b.createdAt as any).getTime() - new Date(a.createdAt as any).getTime();
    case "nameAsc":
    default:
      return a.name.localeCompare(b.name);
  }
};

/**
 * Lista com paginação, busca, filtro de tipo/vinculação e sort — usado pela
 * tabela de disciplinas do evento (EventDisciplineControls).
 *
 * `linkage` e o sort "mostProjects" dependem de projectsCount, que não é um
 * campo persistido em Discipline (é calculado a partir de Project) — nesses
 * casos usa o caminho "computado": busca todas as disciplinas que batem em
 * search/type/eventId, cruza com a contagem de projetos do evento, filtra/
 * ordena/pagina em memória. Sem filtro de vinculação nem sort por projetos,
 * usa o caminho direto (find + sort + skip + limit no banco).
 */
export const listDisciplinesService = async ({
  search = "",
  eventId = null,
  page = 1,
  limit = 10,
  type = "all",
  linkage = "all",
  academicResponsible = "all",
  sort,
  ids = null,
}: ListOpts): Promise<ListResult> => {
  const skip = (page - 1) * limit;
  // ids explícitos = busca compacta por documentos específicos, dispensa o
  // caminho computado (linkage/mostProjects não fazem sentido aqui).
  const needsComputedPath = !ids && (linkage !== "all" || sort === "mostProjects");

  if (!needsComputedPath) {
    const [rawItems, total] = await Promise.all([
      DisciplineRepository.findPaged({ search, eventId, type, academicResponsible, ids, sort, skip, limit }),
      DisciplineRepository.count({ search, eventId, type, academicResponsible, ids }),
    ]);
    const items = await Promise.all(
      rawItems.map(async (d: any) => ({
        ...fmt<Discipline>(d),
        ...(await computeDisciplineFields(String(d._id))),
      })),
    );
    return {
      items,
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
    };
  }

  const [allItems, countMap] = await Promise.all([
    DisciplineRepository.findAllForComputedFilter({ search, eventId, type, academicResponsible }),
    eventId
      ? DisciplineRepository.getProjectsCountMapForEvent(eventId)
      : Promise.resolve(new Map<string, number>()),
  ]);

  let withCounts = allItems.map((d: any) => ({
    doc: d,
    projectsCount: countMap.get(String(d._id)) ?? 0,
  }));

  if (linkage === "linked") withCounts = withCounts.filter((x) => x.projectsCount > 0);
  else if (linkage === "unlinked") withCounts = withCounts.filter((x) => x.projectsCount === 0);

  withCounts.sort((a, b) =>
    sort === "mostProjects"
      ? b.projectsCount - a.projectsCount || a.doc.name.localeCompare(b.doc.name)
      : compareDisciplinesBySort(a.doc, b.doc, sort),
  );

  const total = withCounts.length;
  const items = withCounts.slice(skip, skip + limit).map(({ doc, projectsCount }) => ({
    ...fmt<Discipline>(doc),
    projectsCount,
    evaluatorsCount: undefined,
  }));

  return {
    items,
    total,
    page,
    limit,
    totalPages: Math.ceil(total / limit),
  };
};

/** Recupera disciplina por id, com campos calculados (projectsCount/evaluatorsCount). */
export const getDisciplineByIdService = async (id: string): Promise<DisciplineWithComputed> => {
  const found = await DisciplineRepository.findById(id);
  if (!found) throw new NotFoundError("Disciplina não encontrada.");
  const computed = await computeDisciplineFields(id);
  return { ...fmt<Discipline>(found), ...computed };
};

/**
 * Toda rota de disciplina é aninhada em `/events/:eventId/disciplines` — sem
 * isso, alguém com permissão no evento A poderia ler/editar/remover uma
 * disciplina do evento B só sabendo o id.
 */
export const assertDisciplineBelongsToEvent = async (
  id: string,
  eventId: string,
): Promise<DisciplineWithComputed> => {
  const discipline = await getDisciplineByIdService(id);
  if (discipline.eventId !== eventId) {
    throw new NotFoundError("Disciplina não encontrada neste evento.");
  }
  return discipline;
};

/**
 * Detail page (GET by id): mesma coisa que `assertDisciplineBelongsToEvent`,
 * mais `recentActivity`. Separado do assert de ownership porque este último
 * também é usado nos caminhos de escrita (update/delete/template), onde essa
 * query extra seria desperdício.
 */
export const getDisciplineDetailService = async (
  id: string,
  eventId: string,
): Promise<DisciplineWithComputed & { recentActivity: EventActivityLogEntry[] }> => {
  const discipline = await assertDisciplineBelongsToEvent(id, eventId);
  const recentActivity = await getRecentActivityForResource(eventId, "disciplineId", discipline.id);
  return { ...discipline, recentActivity };
};
