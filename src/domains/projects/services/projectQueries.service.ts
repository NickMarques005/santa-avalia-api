import { Types } from "mongoose";
import { BadRequestError, NotFoundError } from "@utils/errors";
import { CompactDisciplineLink, Project } from "@app-types/features/project/project.types";
import { ProjectRepository } from "../repositories/project.repository";
import { loadProjectStatusResolver } from "./projectStatus.service";
import { getProjectAttentionReasons, getProjectIdsWithoutAttention } from "../helpers/projectAttention.helper";
import { getRecentActivityForResource } from "@domains/activities/services/eventActivity.service";
import { EventActivityLogEntry } from "@app-types/features/activity/activity.types";
import { FormAssignmentRepository } from "@domains/formAssignments/repositories/formAssignment.repository";
import { EvaluationsRepository } from "@domains/evaluations/repositories/evaluations.repository";
import { EVALUATION_STARTED_STATUSES } from "@domains/evaluations/models/evaluation.model.types";
import { DisciplineRepository } from "@domains/disciplines/repositories/discipline.repository";
import { fmt } from "./project.shared";

export const getProjectByIdService = async (id: string): Promise<Project> => {
  if (!Types.ObjectId.isValid(id)) throw new BadRequestError("ID inválido.");
  const project = await ProjectRepository.findById(id);
  if (!project) throw new NotFoundError("Projeto não encontrado.");
  const out = fmt<Project>(project);
  const [isScheduled, resolveStatus] = await Promise.all([
    out.isPublished && FormAssignmentRepository.isProjectScheduled(id),
    loadProjectStatusResolver(out.eventId),
  ]);
  return { ...out, isScheduled, status: resolveStatus(id) };
};

/**
 * Toda rota de projeto é aninhada em `/events/:eventId/projects` — sem isso,
 * alguém com permissão no evento A poderia ler/editar/remover um projeto do
 * evento B só sabendo o id.
 */
export const assertProjectBelongsToEvent = async (id: string, eventId: string): Promise<Project> => {
  const project = await getProjectByIdService(id);
  if (project.eventId !== eventId) {
    throw new NotFoundError("Projeto não encontrado neste evento.");
  }
  return project;
};

/**
 * Detail page (GET by id): mesma coisa que `assertProjectBelongsToEvent`,
 * mais `recentActivity`. Separado do assert de ownership porque este último
 * também é usado nos caminhos de escrita, onde essa query extra seria
 * desperdício.
 */
export const getProjectDetailService = async (
  id: string,
  eventId: string,
): Promise<Project & { recentActivity: EventActivityLogEntry[] }> => {
  const project = await assertProjectBelongsToEvent(id, eventId);
  const [recentActivity, startedCount] = await Promise.all([
    getRecentActivityForResource(eventId, "projectId", project.id),
    countCompletedEvaluationsForProject(project.id),
  ]);
  return { ...project, hasStartedEvaluations: startedCount > 0, recentActivity };
};

/**
 * Resolve `compactDisciplines` (tag reduzida, sem projectsCount/etc — ver
 * `CompactDisciplineLink`) para uma página já paginada de projetos, numa
 * única query pela união dos `disciplineIds` da página (não por projeto —
 * evita N+1). Só chamada quando `?include=compactDisciplines` é pedido,
 * já que a maioria dos consumidores de `listProjectsService` não precisa.
 */
const attachCompactDisciplines = async (items: Project[], eventId?: string | null): Promise<Project[]> => {
  const unionIds = Array.from(new Set(items.flatMap((p) => p.disciplineIds ?? [])));
  if (unionIds.length === 0) return items;

  const disciplines = await DisciplineRepository.findPaged({
    eventId: eventId ?? undefined,
    ids: unionIds,
    limit: unionIds.length,
  });
  const disciplineMap = new Map<string, CompactDisciplineLink>(
    disciplines.map((d: any) => [
      String(d._id),
      {
        id: String(d._id),
        name: d.name,
        avatarUrl: d.image?.url ?? null,
        academicResponsibleName: d.academicResponsibles?.[0]?.name ?? null,
      },
    ]),
  );

  return items.map((p) => ({
    ...p,
    compactDisciplines: (p.disciplineIds ?? [])
      .map((id) => disciplineMap.get(id))
      .filter((d): d is CompactDisciplineLink => Boolean(d)),
  }));
};

export const listProjectsService = async (opts: {
  eventId?: string | null;
  search?: string;
  disciplineId?: string | null;
  sort?: string | null;
  needsAttention?: boolean | null;
  isPublished?: boolean | null;
  // "Agendado" de verdade hoje (ver `Project.isScheduled`) — true/false
  // filtra, undefined/null não filtra por isso.
  scheduled?: boolean | null;
  page?: number;
  limit?: number;
  includeCompactDisciplines?: boolean;
  ids?: string[] | null;
}): Promise<{
  items: Project[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
  /** Projetos do evento em atenção, independente dos outros filtros (só com eventId). */
  attentionTotal?: number;
}> => {
  const page = Math.max(1, opts.page ?? 1);
  const limit = Math.min(100, opts.limit ?? 10);

  // "Em atenção" (ver getProjectAttentionReasons): sem vínculo, form vinculado não publicado ou vínculo
  // restrito sem avaliador. Pendências do evento inteiro numa agregação; quem tem vínculo e nenhuma
  // pendência vira $nin — o resto (inclusive sem vínculo) é o "Em atenção", paginado no banco.
  const issuesByProject = opts.eventId
    ? await FormAssignmentRepository.findAssignmentIssuesByEvent(opts.eventId)
    : null;
  const okProjectIds = issuesByProject ? getProjectIdsWithoutAttention(issuesByProject) : [];
  const needsAttention = Boolean(opts.needsAttention) && !!issuesByProject;
  const excludeIds: string[] = needsAttention ? [...okProjectIds] : [];

  // Calculado 1x pro evento inteiro (mesmo custo já aceito pra
  // needsAttention acima) — serve tanto pro filtro `scheduled` quanto pra
  // anotar `isScheduled` em cada item retornado, sem query por projeto.
  const scheduledProjectIds = opts.eventId
    ? new Set(await FormAssignmentRepository.findScheduledProjectIdsByEvent(opts.eventId))
    : null;

  // Situação (avaliado/incompleto/…) de todos os projetos do evento numa carga só.
  const resolveStatus = opts.eventId ? await loadProjectStatusResolver(opts.eventId) : null;

  // Idem: 1 query pro evento inteiro pra anotar `hasStartedEvaluations` (bloqueia excluir no front).
  const startedProjectIds = opts.eventId
    ? new Set(await EvaluationsRepository.findProjectIdsWithStatusesByEvent(opts.eventId, EVALUATION_STARTED_STATUSES))
    : null;

  let includeIds = opts.ids ?? null;
  if (opts.scheduled === true && scheduledProjectIds) {
    const scheduledArr = Array.from(scheduledProjectIds);
    includeIds = includeIds ? includeIds.filter((id) => scheduledProjectIds.has(id)) : scheduledArr;
  } else if (opts.scheduled === false && scheduledProjectIds) {
    excludeIds.push(...Array.from(scheduledProjectIds));
  }

  const [result, attentionTotal] = await Promise.all([
    ProjectRepository.findPaged({
      eventId: opts.eventId ?? undefined,
      search: opts.search,
      disciplineId: opts.disciplineId,
      sort: opts.sort,
      isPublished: opts.isPublished,
      excludeIds: excludeIds.length > 0 ? excludeIds : null,
      ids: includeIds,
      page,
      limit,
    }),
    opts.eventId
      ? ProjectRepository.countActiveExcluding(opts.eventId, okProjectIds)
      : Promise.resolve(undefined),
  ]);
  let items = result.items.map((p) => fmt<Project>(p));
  items = items.map((p) => ({
    ...p,
    isScheduled: Boolean(p.isPublished && scheduledProjectIds?.has(p.id)),
    status: resolveStatus?.(p.id),
    hasStartedEvaluations: Boolean(startedProjectIds?.has(p.id)),
    attentionReasons: issuesByProject ? getProjectAttentionReasons(issuesByProject.get(p.id)) : undefined,
  }));
  if (opts.includeCompactDisciplines) {
    items = await attachCompactDisciplines(items, opts.eventId);
  }
  return {
    ...result,
    items,
    attentionTotal,
  };
};

/**
 * Quantas Evaluation (não descartadas) do projeto já carregam trabalho do avaliador — em andamento,
 * pausadas ou concluídas (`EVALUATION_STARTED_STATUSES`). Avaliações apenas `scheduled`/`available`
 * (criadas no início do evento, ainda sem resposta) não contam: despublicar não perde nada.
 * (Nome mantido por compatibilidade com o export abaixo.)
 */
export const countCompletedEvaluationsForProject = async (projectId: string): Promise<number> => {
  return EvaluationsRepository.countByProjectAndStatuses(projectId, EVALUATION_STARTED_STATUSES);
};
