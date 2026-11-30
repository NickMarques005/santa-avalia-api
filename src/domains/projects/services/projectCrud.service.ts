import { Types } from "mongoose";
import { BadRequestError, ConflictError, NotFoundError, userSafeMessage } from "@utils/errors";
import { IProjectGroupMember } from "@domains/projects/models/project.model.types";
import { Project } from "@app-types/features/project/project.types";
import { ProjectRepository } from "../repositories/project.repository";
import { CreateProjectInput, ImportProjectsInput, UpdateProjectInput } from "../dtos/project.dto";
import { ImportProjectsResult, runProjectImport } from "../helpers/importProjects.helper";
import { buildAccentInsensitivePattern } from "@utils/helpers/search/accentInsensitiveRegex.helper";
import { resolveUserObjectId } from "@utils/helpers/user/resolveUserObjectId.helper";
import { objectStorageService } from "@resources/storage/services/objectStorage.service";
import { TEMP_FOLDER } from "@app-types/storage/storagePaths.types";
import { recordBulkActivity } from "@domains/activities/helpers/recordBulkActivity.helper";
import { buildBulkActivityMessage } from "@domains/activities/helpers/bulkActivityMessage.helper";
import { checkAndNotifyMainTaskProgress } from "@domains/events/services/eventMainTasks.service";
import { FormAssignmentService } from "@domains/formAssignments/services/formAssignment.service";
import { DisciplineRepository } from "@domains/disciplines/repositories/discipline.repository";
import { generateProjectSlug } from "@utils/helpers/generate/generateResourceSlug.helper";
import { resolveSlugOnRename } from "@utils/helpers/generate/slugLifecycle.helper";
import { bold } from "@utils/helpers/format/inlineMarkup.helper";
import { fmt, notifyProjectChange } from "./project.shared";
import { assertProjectBelongsToEvent, countCompletedEvaluationsForProject } from "./projectQueries.service";

type CreateOpts = CreateProjectInput & {
  eventId: string;
  createdBy?: string | null;
};

/** Violação do índice único do slug (E11000). Raríssima com hash de 8 hex, mas barata de tratar. */
const isDuplicateSlugError = (err: unknown): boolean => {
  const e = err as { code?: number; keyPattern?: Record<string, unknown>; message?: string };
  return e?.code === 11000 && (Boolean(e.keyPattern?.slug) || /slug/i.test(e.message ?? ""));
};

/** Slug nasce com o projeto; em colisão do hash, tenta de novo com outro. */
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
  const duplicate = await ProjectRepository.existsNameInEvent(eventId, `^\\s*${buildAccentInsensitivePattern(name)}\\s*$`);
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
  const existing = await ProjectRepository.findActiveNamesByEvent(eventId);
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
      try { await objectStorageService.deleteImage(imageId); } catch { /* falha ao apagar a imagem não impede a exclusão do projeto */ }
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
