import { Types } from "mongoose";
import { BadRequestError, ConflictError, NotFoundError, userSafeMessage } from "@utils/errors";
import { IProjectGroupMember } from "@app-types/models/project.model.types";
import { CompactDisciplineLink, Project } from "@app-types/features/project/project.types";
import { ProjectRepository } from "../repositories/project.repository";
import { loadProjectStatusResolver } from "./projectStatus.service";
import { CreateProjectInput, ImportProjectsInput, UpdateProjectInput } from "../dtos/project.dto";
import { ProjectModel } from "../models/project.model";
import { ImportProjectsResult, runProjectImport } from "../helpers/importProjects.helper";
import { getProjectAttentionReasons, getProjectIdsWithoutAttention } from "../helpers/projectAttention.helper";
import { buildAccentInsensitivePattern } from "@utils/helpers/search/accentInsensitiveRegex.helper";
import * as userRepo from "@domains/users/repositories/user.repository";
import { resolveUserObjectId } from "@utils/helpers/user/resolveUserObjectId.helper";
import { objectStorageService } from "@resources/storage/services/objectStorage.service";
import { TEMP_FOLDER } from "@app-types/storage/storagePaths.types";
import { buildActivityActor } from "@domains/activities/helpers/buildActivityActor.helper";
import { getRecentActivityForResource, recordEventActivity } from "@domains/activities/services/eventActivity.service";
import { recordBulkActivity } from "@domains/activities/helpers/recordBulkActivity.helper";
import { buildBulkActivityMessage } from "@domains/activities/helpers/bulkActivityMessage.helper";
import { emitResourceSocket } from "@domains/events/helpers/emitResourceSocket.helper";
import { checkAndNotifyMainTaskProgress } from "@domains/events/services/eventMainTasks.service";
import { EventActivityKind, EventActivityLogEntry } from "@app-types/features/activity/activity.types";
import { EventResourceSubType } from "@app-types/features/event/event.socket.types";
import { FormAssignmentRepository } from "@domains/formAssignments/repositories/formAssignment.repository";
import { FormAssignmentService } from "@domains/formAssignments/services/formAssignment.service";
import { FormModel } from "@domains/forms/models/form.model";
import { AcademicEventModel } from "@domains/events/models/event.model";
import { ProjectSessionAssignmentRepository } from "@domains/eventSessions/repositories/projectSessionAssignment.repository";
import { EvaluationsRepository } from "@domains/evaluations/repositories/evaluations.repository";
import { EVALUATION_PENDING_STATUSES, EVALUATION_STARTED_STATUSES } from "@app-types/models/evaluation.model.types";
import { createEvaluationsForProject } from "@domains/evaluations/services/evaluation.service";
import { DisciplineRepository } from "@domains/discipline/repositories/discipline.repository";
import { withAvatarUrl } from "@utils/helpers/image/resolveAvatarUrl.helper";
import { generateProjectSlug } from "@utils/helpers/generate/generateResourceSlug.helper";
import { resolveSlugOnRename } from "@utils/helpers/generate/slugLifecycle.helper";
import { createEntityFormatter } from "@utils/helpers/format/entityFormatter.helper";
import { bold } from "@utils/helpers/format/inlineMarkup.helper";

const fmt = createEntityFormatter<Project>(withAvatarUrl);

/**
 * EventActivity + socket kind:"resource" para mudanças em Project.
 * Best-effort — nunca derruba a resposta da request.
 */
const notifyProjectChange = async (
  project: Project,
  userId: string | null | undefined,
  subType: EventResourceSubType,
  kind: EventActivityKind,
  message: string,
  opts?: { skipActivity?: boolean },
) => {
  try {
    const actingUser = userId ? await userRepo.findUserByUid(userId) : null;
    const actor = actingUser ? buildActivityActor(actingUser) : undefined;

    // skipActivity: usado pelo bulk (deleteManyProjectsService/
    // archiveManyProjectsService), que grava 1 única EventActivity resumindo
    // o lote inteiro em vez de 1 por item.
    if (!opts?.skipActivity) {
      await recordEventActivity({
        eventId: project.eventId,
        kind,
        scope: "project",
        message,
        entity: { type: "project", label: project.name },
        actor,
        resources: { projectId: project.id },
      });
    }

    emitResourceSocket(
      project.eventId,
      "project",
      subType,
      project.id,
      actor?.id ?? userId ?? "system",
      subType === "project_deleted" ? undefined : project,
    );
  } catch (err) {
    console.error("(notifyProjectChange) Falha ao registrar activity/emitir socket:", err);
  }
};

type CreateOpts = CreateProjectInput & {
  eventId: string;
  createdBy?: string | null;
};

/** Violação do índice único do slug (E11000). Raríssima com hash de 8 hex, mas barata de tratar. */
const isDuplicateSlugError = (err: unknown): boolean => {
  const e = err as { code?: number; keyPattern?: Record<string, unknown>; message?: string };
  return e?.code === 11000 && (Boolean(e.keyPattern?.slug) || /slug/i.test(e.message ?? ""));
};

/** Slug nasce com o projeto (RDN de slugs §2.4); em colisão do hash, tenta de novo com outro. */
const createWithUniqueSlug = async (data: Parameters<typeof ProjectRepository.create>[0]) => {
  const MAX_ATTEMPTS = 3;
  for (let attempt = 1; ; attempt++) {
    try {
      return await ProjectRepository.create({
        ...data,
        slug: generateProjectSlug(data.name as string),
        slugHistorico: [],
      });
    } catch (err) {
      if (attempt >= MAX_ATTEMPTS || !isDuplicateSlugError(err)) throw err;
    }
  }
};

export const createProjectService = async (
  opts: CreateOpts,
  // lote (importação): o chamador grava 1 EventActivity e checa as tarefas principais uma vez só
  bulk = false,
): Promise<Project> => {
  const { name, description, groupMembers, disciplineIds, eventId, createdBy } = opts;

  if (!Types.ObjectId.isValid(eventId)) throw new BadRequestError("eventId inválido.");

  // Resolve createdBy: Firebase UID → MongoDB ObjectId
  const createdByOid = await resolveUserObjectId(createdBy);

  // Duplicidade por (eventId + name) ignorando acento/caixa — o índice único só barra o nome idêntico
  const duplicate = await ProjectModel.exists({
    eventId,
    isDeleted: false,
    name: { $regex: `^\\s*${buildAccentInsensitivePattern(name)}\\s*$`, $options: "i" },
  });
  if (duplicate) throw new ConflictError("Já existe um projeto com esse nome neste evento.");

  const disciplineOids = (disciplineIds ?? []).map((id) => new Types.ObjectId(id));

  // Mover imagem de capa de temp para permanente
  const rawImage = opts.image ?? null;
  let projectImage: { url: string; imageId: string | null } | null = rawImage
    ? { url: rawImage.url, imageId: rawImage.imageId ?? null }
    : null;
  if (projectImage?.imageId?.startsWith(`${TEMP_FOLDER}/`)) {
    const moved = await objectStorageService.moveImageFromTemp(projectImage.imageId, "project");
    projectImage = { url: moved.newUrl, imageId: moved.newPublicId };
  }

  // Mover avatares dos membros de temp para permanente
  const processedMembers: IProjectGroupMember[] = await Promise.all(
    groupMembers.map(async (m) => {
      const avatarId = (m as any).avatarId as string | null | undefined;
      if (!avatarId?.startsWith(`${TEMP_FOLDER}/`)) return m as unknown as IProjectGroupMember;
      const moved = await objectStorageService.moveImageFromTemp(avatarId, "project-group-member");
      return { ...m, avatar: moved.newUrl, avatarId: moved.newPublicId } as unknown as IProjectGroupMember;
    }),
  );

  const created = await createWithUniqueSlug({
    name,
    description: description ?? "",
    image: projectImage ?? undefined,
    groupMembers: processedMembers,
    eventId: new Types.ObjectId(eventId),
    disciplineIds: disciplineOids,
    formIds: [],
    evaluationIds: [],
    isPublished: false,
    createdBy: createdByOid,
  });

  const projectOut = fmt<Project>(created);
  notifyProjectChange(projectOut, createdBy, "project_created", "project-created", `Projeto ${bold(projectOut.name)} foi criado.`, {
    skipActivity: bulk,
  });
  // resources (EventMainTask) pode ter virado true com essa criação.
  if (!bulk) checkAndNotifyMainTaskProgress(projectOut.eventId, createdBy);
  return projectOut;
};

/** Importação CSV de projetos do evento — ver runProjectImport; projeto nasce rascunho como no create. */
export const importProjectsService = async (
  eventId: string,
  items: ImportProjectsInput["items"],
  createdBy: string,
): Promise<ImportProjectsResult> => {
  const existing = await ProjectModel.find({ eventId, isDeleted: false }).select("name").lean();
  const result = await runProjectImport({
    items,
    existingNames: existing.map((p) => p.name),
    owner: { eventId },
    createdBy,
    create: (item, disciplineIds) => createProjectService({ ...item, disciplineIds, eventId, createdBy }, true),
  });

  if (result.created.length > 0) {
    await recordBulkActivity(
      eventId,
      createdBy,
      "project-created",
      "project",
      buildBulkActivityMessage(result.created.length, "projeto", "projetos", "criado", "criados"),
    );
    checkAndNotifyMainTaskProgress(eventId, createdBy);
  }
  return result;
};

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
      ? ProjectModel.countDocuments({
          eventId: opts.eventId,
          isDeleted: false,
          _id: { $nin: okProjectIds.map((id) => new Types.ObjectId(id)) },
        })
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

export const updateProjectService = async (
  id: string,
  updates: UpdateProjectInput,
  updatedBy?: string | null,
): Promise<Project> => {
  if (!Types.ObjectId.isValid(id)) throw new BadRequestError("ID inválido.");

  const payload: Record<string, unknown> = { ...updates };

  // Renomear regenera a parte do nome do slug (hash preservado) e, se o projeto já estava
  // publicado, arquiva o slug anterior para o link compartilhado continuar resolvendo.
  if (updates.name !== undefined) {
    const current = await ProjectRepository.findByIdLean(id);
    if (current && updates.name !== current.name) {
      if (current.slug) {
        const renamed = resolveSlugOnRename({
          currentSlug: current.slug,
          history: current.slugHistorico ?? [],
          newName: updates.name,
          wasPublished: current.isPublished === true,
          generate: generateProjectSlug,
        });
        if (renamed.changed) {
          payload.slug = renamed.slug;
          payload.slugHistorico = renamed.slugHistorico;
        }
      } else {
        // Projeto anterior à feature e ainda sem backfill: nasce com slug novo (sem histórico).
        payload.slug = generateProjectSlug(updates.name);
      }
    }
  }

  // Mover imagem de capa de temp para permanente
  if (updates.image !== undefined) {
    let newImage: { url: string; imageId: string | null } | null = updates.image
      ? { url: updates.image.url, imageId: updates.image.imageId ?? null }
      : null;
    if (newImage?.imageId?.startsWith(`${TEMP_FOLDER}/`)) {
      const current = await ProjectRepository.findById(id);
      const oldImageId = (current as any)?.image?.imageId ?? null;

      const moved = await objectStorageService.moveImageFromTemp(newImage.imageId, "project");
      newImage = { url: moved.newUrl, imageId: moved.newPublicId };

      if (oldImageId && oldImageId !== moved.newPublicId) {
        try {
          await objectStorageService.deleteImage(oldImageId);
        } catch (err) {
          console.warn("(updateProjectService) Falha ao deletar imagem antiga do Cloudinary:", err);
        }
      }
    }
    payload.image = newImage;
  }

  // Mover avatares dos membros de temp para permanente
  if (updates.groupMembers) {
    payload.groupMembers = await Promise.all(
      updates.groupMembers.map(async (m) => {
        const avatarId = (m as any).avatarId as string | null | undefined;
        if (!avatarId?.startsWith(`${TEMP_FOLDER}/`)) return m;
        const moved = await objectStorageService.moveImageFromTemp(avatarId, "project-group-member");
        return { ...m, avatar: moved.newUrl, avatarId: moved.newPublicId };
      }),
    );
  }

  if (updates.disciplineIds) {
    payload.disciplineIds = updates.disciplineIds.map((did) => new Types.ObjectId(did));
  }
  if (updates.submissionDate !== undefined) {
    payload.submissionDate = updates.submissionDate ? new Date(updates.submissionDate) : null;
  }
  const updatedByOid = await resolveUserObjectId(updatedBy);
  if (updatedByOid) {
    payload.updatedBy = updatedByOid;
  }

  const updated = await ProjectRepository.updateById(id, payload as any);
  if (!updated) throw new NotFoundError("Projeto não encontrado.");
  const projectOut = fmt<Project>(updated);
  notifyProjectChange(projectOut, updatedBy, "project_updated", "project-updated", `Projeto ${bold(projectOut.name)} foi atualizado.`);
  return projectOut;
};

// publishProjectService antigo (setava status="submitted", semântica de
// "aluno enviou o projeto") foi removido na Fase 3 — esse conceito não
// existe mais no modelo novo. Abaixo, a publicação de verdade (RDN 3.6).

/**
 * Publica o projeto (`isPublished: false → true`) — trava vínculos de formulário e
 * avaliadores (FormAssignment), além de excluir/arquivar o projeto e excluir/arquivar/
 * despublicar os formulários vinculados. Nome, descrição, imagem, membros, data de entrega
 * e disciplinas seguem editáveis (não mudam o que/quem/como é avaliado). Exige, nesta ordem:
 * 1. Ao menos 1 FormAssignment vinculado ao projeto.
 * 2. Cada FormAssignment referencia um Form com status "published".
 * 3. Soma de relativeWeight dos FormAssignments = 100, SE algum estiver definido.
 */
/**
 * Projeto publicado com o evento já `in_progress` (criado/republicado depois do `event-start`) → gera na hora as
 * avaliações dele; `createEvaluationsForProject` ignora evento que não está em andamento (o `event-start` cobre
 * os demais casos). Best-effort: o projeto já está publicado e a criação é idempotente — falhar aqui só loga.
 */
const materializeEvaluationsOnPublish = async (eventId: string, projectId: string): Promise<void> => {
  try {
    await createEvaluationsForProject(eventId, projectId);
  } catch (err) {
    console.error("(publishProjectService) Falha ao criar Evaluations do projeto publicado:", err);
  }
};

/**
 * Projeto despublicado sai da avaliação: apaga as avaliações ainda sem trabalho (`scheduled`/`available`) pra não
 * sobrarem pro avaliador. Iniciadas/concluídas ficam (só existem no override de emergência) e `not_evaluated`/
 * `no_show` ficam como histórico. Republicar recria as pendentes. Best-effort, como `materializeEvaluationsOnPublish`.
 */
const discardPendingEvaluationsOnUnpublish = async (projectId: string): Promise<void> => {
  try {
    await EvaluationsRepository.deleteByProjectAndStatuses(projectId, EVALUATION_PENDING_STATUSES);
  } catch (err) {
    console.error("(unpublishProjectService) Falha ao descartar Evaluations pendentes do projeto:", err);
  }
};

/**
 * Republicar devolve ao avaliador as `in_progress` bloqueadas pela retirada. Se um form do projeto estiver com a revisão
 * pausando as respostas, as avaliações dele voltam para a pausa da revisão (inclusive as recém-criadas).
 */
const releaseWithdrawalLocksOnPublish = async (projectId: string, formIds: string[]): Promise<void> => {
  try {
    await EvaluationsRepository.unlockProjectWithdrawalLocks(projectId);
    const paused = await FormModel.find({ _id: { $in: formIds }, "revisionState.pauseResponses": true })
      .select("_id revisionState.startedById")
      .lean();
    for (const form of paused) {
      await EvaluationsRepository.lockOpenEvaluationsForFormRevision(String(form._id), form.revisionState?.startedById ?? null);
    }
  } catch (err) {
    console.error("(publishProjectService) Falha ao liberar as avaliações do projeto retirado:", err);
  }
};

/**
 * Evento em andamento com sessões designadas (`sessionMode: "assigned"`): o projeto só entra se cada vínculo restrito ao
 * período da sessão já estiver numa sessão — a mesma exigência da prontidão (`sessions_unassigned`) que vale ao
 * publicar o evento. Sem isso as avaliações nasceriam sem janela de sessão. Antes do início a prontidão cobre.
 */
const assertSessionsAssignedForLivePublish = async (
  eventId: string,
  assignments: { _id: unknown; restrictedToSessionPeriod?: boolean }[],
): Promise<void> => {
  const event = await AcademicEventModel.findById(eventId).select("status settings.evaluation.sessionMode").lean();
  if (event?.status !== "in_progress" || (event.settings?.evaluation?.sessionMode ?? "free") !== "assigned") return;
  const sessionBound = assignments.filter((a) => a.restrictedToSessionPeriod !== false);
  if (sessionBound.length === 0) return;
  const psa = await ProjectSessionAssignmentRepository.findByFormAssignmentIds(sessionBound.map((a) => String(a._id)));
  const assigned = new Set(psa.map((s) => String(s.formAssignmentId)));
  if (sessionBound.some((a) => !assigned.has(String(a._id)))) {
    throw new BadRequestError(
      "O evento usa sessões designadas — coloque cada vínculo deste projeto restrito ao período da sessão em uma sessão antes de publicá-lo.",
      "SESSIONS_UNASSIGNED",
    );
  }
};

export const publishProjectService = async (
  id: string,
  actorId?: string | null,
  opts?: { skipActivity?: boolean },
): Promise<Project> => {
  const project = await getProjectByIdService(id);
  if (project.isPublished) throw new ConflictError("Projeto já está publicado.");

  const assignments = await FormAssignmentRepository.findByProject(id);
  if (assignments.length === 0) {
    throw new BadRequestError("Projeto precisa de ao menos um formulário vinculado (FormAssignment) para ser publicado.");
  }

  const forms = await FormModel.find({ _id: { $in: assignments.map((a) => a.formId) } })
    .select("_id status")
    .lean();
  const statusByFormId = new Map(forms.map((f) => [String(f._id), f.status]));
  const unpublished = assignments.find((a) => statusByFormId.get(String(a.formId)) !== "published");
  if (unpublished) {
    throw new BadRequestError("Todos os formulários vinculados precisam estar publicados.");
  }

  const withWeight = assignments.filter((a) => a.relativeWeight != null);
  if (withWeight.length > 0) {
    const sum = withWeight.reduce((acc, a) => acc + (a.relativeWeight ?? 0), 0);
    if (Math.abs(sum - 100) > 0.001) {
      throw new BadRequestError(`A soma dos pesos relativos definidos precisa ser 100 (atual: ${sum}).`);
    }
  }

  await assertSessionsAssignedForLivePublish(String(project.eventId), assignments);

  const updated = await ProjectRepository.updateById(id, { isPublished: true, publishedAt: new Date() });
  if (!updated) throw new NotFoundError("Projeto não encontrado.");
  await materializeEvaluationsOnPublish(String(updated.eventId), id);
  await releaseWithdrawalLocksOnPublish(id, assignments.map((a) => String(a.formId)));
  const projectOut = fmt<Project>(updated);
  notifyProjectChange(projectOut, actorId, "project_published", "project-published", `Projeto ${bold(projectOut.name)} foi publicado.`, opts);
  return projectOut;
};

export type PublishManyProjectsResult = {
  published: string[];
  failed: { id: string; reason: string }[];
};

/**
 * Bulk-publish — mesmo padrão de `archiveManyProjectsService`: cada id passa pelas MESMAS regras do
 * publish singular (vínculo, forms publicados, pesos) e falha isoladamente, sem abortar o lote; 1
 * única EventActivity resume os publicados (cada um ainda emite seu socket individual).
 */
export const publishManyProjectsService = async (
  ids: string[],
  eventId: string,
  actorId?: string | null,
): Promise<PublishManyProjectsResult> => {
  const published: string[] = [];
  const failed: { id: string; reason: string }[] = [];

  for (const id of ids) {
    try {
      await assertProjectBelongsToEvent(id, eventId);
      await publishProjectService(id, actorId, { skipActivity: true });
      published.push(id);
    } catch (err: any) {
      failed.push({ id, reason: userSafeMessage(err, "Erro ao publicar projeto") });
    }
  }

  if (published.length > 0) {
    await recordBulkActivity(
      eventId,
      actorId,
      "project-published",
      "project",
      buildBulkActivityMessage(published.length, "projeto", "projetos", "publicado", "publicados"),
    );
  }

  return { published, failed };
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

/** Despublica livremente, a menos que já haja Evaluation em andamento/concluída — nesse caso, exige override de emergência. */
export const unpublishProjectService = async (id: string, actorId?: string | null): Promise<Project> => {
  const project = await getProjectByIdService(id);
  if (!project.isPublished) throw new ConflictError("Projeto não está publicado.");

  const startedCount = await countCompletedEvaluationsForProject(id);
  if (startedCount > 0) {
    throw new ConflictError(
      "Este projeto tem avaliações em andamento ou concluídas — use o override de emergência (organizador/admin).",
    );
  }

  const updated = await ProjectRepository.updateById(id, { isPublished: false, publishedAt: null });
  if (!updated) throw new NotFoundError("Projeto não encontrado.");
  await discardPendingEvaluationsOnUnpublish(id);
  const projectOut = fmt<Project>(updated);
  notifyProjectChange(projectOut, actorId, "project_unpublished", "project-unpublished", `Projeto ${bold(projectOut.name)} foi despublicado.`);
  return projectOut;
};

/**
 * Despublica ignorando a checagem de Evaluation completed — ação de risco
 * elevado, só organizer/admin (garantido pelo middleware de rota, não
 * `canManageResources`). Sempre grava EventActivity com kind próprio para
 * ficar destacado no histórico. É a "retirada" do projeto no evento em andamento:
 * as `completed` seguem contando (ver `isRankableProject`), as `in_progress` ficam
 * bloqueadas até republicar e as pendentes são descartadas.
 */
export const emergencyUnpublishProjectService = async (id: string, actorId?: string | null): Promise<Project> => {
  const project = await getProjectByIdService(id);
  if (!project.isPublished) throw new ConflictError("Projeto não está publicado.");

  const updated = await ProjectRepository.updateById(id, { isPublished: false, publishedAt: null });
  if (!updated) throw new NotFoundError("Projeto não encontrado.");
  await discardPendingEvaluationsOnUnpublish(id);
  await EvaluationsRepository.lockStartedEvaluationsForProjectWithdrawal(id, await resolveUserObjectId(actorId ?? null));
  const projectOut = fmt<Project>(updated);
  notifyProjectChange(
    projectOut,
    actorId,
    "project_unpublished",
    "project-emergency-unpublished",
    `Projeto ${bold(projectOut.name)} foi despublicado via override de emergência.`,
  );
  return projectOut;
};

export const archiveProjectService = async (
  id: string,
  archivedBy?: string | null,
  opts?: { skipActivity?: boolean },
): Promise<Project> => {
  // Arquivar tira o projeto de circulação; com avaliadores já escalados, o caminho é despublicar antes
  // (o que passa pela checagem de avaliações iniciadas / override de emergência).
  const current = await ProjectRepository.findById(id);
  if (current?.isPublished) {
    throw new ConflictError("Projeto publicado não pode ser arquivado — despublique-o primeiro.");
  }

  const archivedByOid = await resolveUserObjectId(archivedBy);
  const archived = await ProjectRepository.setArchived(id, true, archivedByOid);
  if (!archived) throw new NotFoundError("Projeto não encontrado.");
  const projectOut = fmt<Project>(archived);
  notifyProjectChange(projectOut, archivedBy, "project_archived", "project-archived", `Projeto ${bold(projectOut.name)} foi arquivado.`, opts);
  return projectOut;
};

export const unarchiveProjectService = async (
  id: string,
  archivedBy?: string | null,
  opts?: { skipActivity?: boolean },
): Promise<Project> => {
  const archivedByOid = await resolveUserObjectId(archivedBy);
  const unarchived = await ProjectRepository.setArchived(id, false, archivedByOid);
  if (!unarchived) throw new NotFoundError("Projeto não encontrado.");
  const projectOut = fmt<Project>(unarchived);
  notifyProjectChange(projectOut, archivedBy, "project_unarchived", "project-unarchived", `Projeto ${bold(projectOut.name)} foi desarquivado.`, opts);
  return projectOut;
};

export const deleteProjectService = async (
  id: string,
  deletedBy?: string | null,
  hard = false,
  opts?: { skipActivity?: boolean },
): Promise<Project | null> => {
  if (!Types.ObjectId.isValid(id)) throw new BadRequestError("ID inválido.");

  // Excluir apaga os vínculos (e as designações de sessão) e deixaria as Evaluation órfãs. Por isso:
  // publicado → despublicar antes; com avaliação iniciada → nunca exclui (arquiva, preservando o trabalho
  // dos avaliadores). Vale para soft e hard delete.
  const current = await ProjectRepository.findById(id);
  if (current) {
    if ((await countCompletedEvaluationsForProject(id)) > 0) {
      throw new ConflictError(
        "Este projeto tem avaliações em andamento ou concluídas e não pode ser excluído. Para preservá-las, arquive o projeto (despublicando-o antes, se estiver publicado).",
      );
    }
    if (current.isPublished) {
      throw new ConflictError("Projeto publicado não pode ser excluído — despublique-o primeiro.");
    }
  }

  if (hard) {
    const d = await ProjectRepository.deleteById(id);
    if (!d) return null;

    // Rompe FormAssignments/ProjectSessionAssignments do projeto — sem isso
    // ficariam órfãos, apontando pra um projeto que não existe mais.
    await FormAssignmentService.cascadeUnlinkFormAssignmentsByProject(id);

    const imageId = (d as any)?.image?.imageId;
    if (imageId) {
      try { await objectStorageService.deleteImage(imageId); } catch {}
    }
    const projectOut = fmt<Project>(d);
    notifyProjectChange(projectOut, deletedBy, "project_deleted", "project-deleted", `Projeto ${bold(projectOut.name)} foi removido.`, opts);
    return projectOut;
  }

  const deletedByOid = await resolveUserObjectId(deletedBy);
  const d = await ProjectRepository.softDeleteById(id, deletedByOid);
  if (!d) throw new NotFoundError("Projeto não encontrado.");

  // Mesmo em soft delete, os vínculos precisam ser rompidos de verdade (não
  // só "escondidos") — se o projeto for restaurado depois, os vínculos têm
  // que ser refeitos do zero, não ressurgir sozinhos.
  await FormAssignmentService.cascadeUnlinkFormAssignmentsByProject(id);

  const imageId = (d as any)?.image?.imageId;
  if (imageId) {
    try {
      await objectStorageService.deleteImage(imageId);
    } catch (err) {
      console.warn("(deleteProjectService) Falha ao deletar imagem do Cloudinary:", err);
    }
  }

  const projectOut = fmt<Project>(d);
  notifyProjectChange(projectOut, deletedBy, "project_deleted", "project-deleted", `Projeto ${bold(projectOut.name)} foi removido.`, opts);
  return projectOut;
};

/**
 * Bulk-delete — mesmo padrão de `deleteManyFormsService`/
 * `deleteManyDisciplinesService`: 1 endpoint só, loop sequencial não-
 * transacional, 1 EventActivity resumindo o lote no fim (cada item ainda
 * emite seu socket individual via `skipActivity`).
 */
export type DeleteManyProjectsResult = {
  deleted: string[];
  failed: { id: string; reason: string }[];
};

export const deleteManyProjectsService = async (
  ids: string[],
  eventId: string,
  deletedBy?: string | null,
  hard = false,
): Promise<DeleteManyProjectsResult> => {
  const deleted: string[] = [];
  const failed: { id: string; reason: string }[] = [];

  for (const id of ids) {
    try {
      await assertProjectBelongsToEvent(id, eventId);
      await deleteProjectService(id, deletedBy, hard, { skipActivity: true });
      deleted.push(id);
    } catch (err: any) {
      failed.push({ id, reason: userSafeMessage(err, "Erro ao remover projeto") });
    }
  }

  if (deleted.length > 0) {
    await recordBulkActivity(
      eventId,
      deletedBy,
      "project-deleted",
      "project",
      buildBulkActivityMessage(deleted.length, "projeto", "projetos", "removido", "removidos"),
    );
  }

  return { deleted, failed };
};

export type ArchiveManyProjectsResult = {
  archived: string[];
  failed: { id: string; reason: string }[];
};

/** Bulk-archive — mesmo padrão de `deleteManyProjectsService`. */
export const archiveManyProjectsService = async (
  ids: string[],
  eventId: string,
  archivedBy?: string | null,
): Promise<ArchiveManyProjectsResult> => {
  const archived: string[] = [];
  const failed: { id: string; reason: string }[] = [];

  for (const id of ids) {
    try {
      await assertProjectBelongsToEvent(id, eventId);
      await archiveProjectService(id, archivedBy, { skipActivity: true });
      archived.push(id);
    } catch (err: any) {
      failed.push({ id, reason: userSafeMessage(err, "Erro ao arquivar projeto") });
    }
  }

  if (archived.length > 0) {
    await recordBulkActivity(
      eventId,
      archivedBy,
      "project-archived",
      "project",
      buildBulkActivityMessage(archived.length, "projeto", "projetos", "arquivado", "arquivados"),
    );
  }

  return { archived, failed };
};

export const linkDisciplineService = async (
  projectId: string,
  disciplineId: string,
): Promise<Project> => {
  if (!Types.ObjectId.isValid(projectId) || !Types.ObjectId.isValid(disciplineId)) {
    throw new BadRequestError("IDs inválidos.");
  }
  const updated = await ProjectRepository.addDisciplineToProject(projectId, disciplineId);
  if (!updated) throw new NotFoundError("Projeto não encontrado.");
  const projectOut = fmt<Project>(updated);
  const discipline = await DisciplineRepository.findByIdLean(disciplineId);
  notifyProjectChange(
    projectOut,
    null,
    "project_updated",
    "project-updated",
    `Disciplina ${bold(discipline?.name ?? "")} vinculada ao projeto ${bold(projectOut.name)}.`,
  );
  return projectOut;
};

export const ProjectService = {
  createProjectService,
  importProjectsService,
  getProjectByIdService,
  assertProjectBelongsToEvent,
  getProjectDetailService,
  listProjectsService,
  updateProjectService,
  publishProjectService,
  publishManyProjectsService,
  countCompletedEvaluationsForProject,
  unpublishProjectService,
  emergencyUnpublishProjectService,
  archiveProjectService,
  archiveManyProjectsService,
  unarchiveProjectService,
  deleteProjectService,
  deleteManyProjectsService,
  linkDisciplineService,
};
