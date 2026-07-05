import { Types } from "mongoose";
import { BadRequestError, ConflictError, NotFoundError } from "@utils/errors";
import { IProjectGroupMember } from "@app-types/models/project.model.types";
import { Project } from "@app-types/features/project/project.types";
import { ProjectRepository } from "../repositories/project.repository";
import { CreateProjectInput, UpdateProjectInput } from "../dtos/project.dto";
import * as userRepo from "@domains/users/repositories/user.repository";
import formatEntityId from "@utils/helpers/format/formatEntityId.helpers";
import { processImageService } from "@resources/cloudinary/services/processImageService";
import { TEMP_FOLDER } from "@app-types/storage/storagePaths.types";

const fmt = <T = Project>(doc: unknown): T =>
  formatEntityId(doc, { removeV: true, dateToIso: true, deep: true }) as T;

type CreateOpts = CreateProjectInput & {
  eventId: string;
  createdBy?: string | null;
};

export const createProjectService = async (opts: CreateOpts): Promise<Project> => {
  const { name, description, groupMembers, disciplineIds, eventId, createdBy } = opts;

  if (!Types.ObjectId.isValid(eventId)) throw new BadRequestError("eventId inválido.");

  // Resolve createdBy: Firebase UID → MongoDB ObjectId
  let createdByOid: Types.ObjectId | null = null;
  if (createdBy) {
    if (Types.ObjectId.isValid(createdBy)) {
      createdByOid = new Types.ObjectId(createdBy);
    } else {
      const user = await userRepo.findUserByUid(createdBy);
      if (user) createdByOid = user._id as Types.ObjectId;
    }
  }

  // Evita duplicidade por (eventId + name) — complementa o índice único do modelo
  const existing = await ProjectRepository.findPaged({ eventId, page: 1, limit: 1 });
  const duplicate = existing.items.some(
    (p) => (p as any).name?.toLowerCase() === name.toLowerCase(),
  );
  if (duplicate) throw new ConflictError("Já existe um projeto com esse nome neste evento.");

  const disciplineOids = (disciplineIds ?? []).map((id) => new Types.ObjectId(id));

  // Mover imagem de capa de temp para permanente
  const rawImage = opts.image ?? null;
  let projectImage: { url: string; imageId: string | null } | null = rawImage
    ? { url: rawImage.url, imageId: rawImage.imageId ?? null }
    : null;
  if (projectImage?.imageId?.startsWith(`${TEMP_FOLDER}/`)) {
    const moved = await processImageService.moveImageFromTemp(projectImage.imageId, "project");
    projectImage = { url: moved.newUrl, imageId: moved.newPublicId };
  }

  // Mover avatares dos membros de temp para permanente
  const processedMembers: IProjectGroupMember[] = await Promise.all(
    groupMembers.map(async (m) => {
      const avatarId = (m as any).avatarId as string | null | undefined;
      if (!avatarId?.startsWith(`${TEMP_FOLDER}/`)) return m as unknown as IProjectGroupMember;
      const moved = await processImageService.moveImageFromTemp(avatarId, "project-group-member");
      return { ...m, avatar: moved.newUrl, avatarId: moved.newPublicId } as unknown as IProjectGroupMember;
    }),
  );

  const created = await ProjectRepository.create({
    name,
    description: description ?? "",
    image: projectImage ?? undefined,
    groupMembers: processedMembers,
    eventId: new Types.ObjectId(eventId),
    disciplineIds: disciplineOids,
    formIds: [],
    evaluationIds: [],
    status: "draft",
    createdBy: createdByOid,
  });

  return fmt(created);
};

export const getProjectByIdService = async (id: string): Promise<Project> => {
  if (!Types.ObjectId.isValid(id)) throw new BadRequestError("ID inválido.");
  const project = await ProjectRepository.findById(id);
  if (!project) throw new NotFoundError("Projeto não encontrado.");
  return fmt(project);
};

export const listProjectsService = async (opts: {
  eventId?: string | null;
  page?: number;
  limit?: number;
}): Promise<{ items: Project[]; total: number; page: number; limit: number; totalPages: number }> => {
  const page = Math.max(1, opts.page ?? 1);
  const limit = Math.min(100, opts.limit ?? 10);
  const result = await ProjectRepository.findPaged({ eventId: opts.eventId ?? undefined, page, limit });
  return {
    ...result,
    items: result.items.map((p) => fmt(p)),
  };
};

export const updateProjectService = async (
  id: string,
  updates: UpdateProjectInput,
  updatedBy?: string | null,
): Promise<Project> => {
  if (!Types.ObjectId.isValid(id)) throw new BadRequestError("ID inválido.");

  const payload: Record<string, unknown> = { ...updates };

  // Mover imagem de capa de temp para permanente
  if (updates.image !== undefined) {
    let newImage: { url: string; imageId: string | null } | null = updates.image
      ? { url: updates.image.url, imageId: updates.image.imageId ?? null }
      : null;
    if (newImage?.imageId?.startsWith(`${TEMP_FOLDER}/`)) {
      const current = await ProjectRepository.findById(id);
      const oldImageId = (current as any)?.image?.imageId ?? null;

      const moved = await processImageService.moveImageFromTemp(newImage.imageId, "project");
      newImage = { url: moved.newUrl, imageId: moved.newPublicId };

      if (oldImageId && oldImageId !== moved.newPublicId) {
        try {
          await processImageService.deleteImage(oldImageId);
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
        const moved = await processImageService.moveImageFromTemp(avatarId, "project-group-member");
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
  if (updatedBy && Types.ObjectId.isValid(updatedBy)) {
    payload.updatedBy = new Types.ObjectId(updatedBy);
  }

  const updated = await ProjectRepository.updateById(id, payload as any);
  if (!updated) throw new NotFoundError("Projeto não encontrado.");
  return fmt(updated);
};

export const publishProjectService = async (
  id: string,
  updatedBy?: string | null,
): Promise<Project> => {
  if (!Types.ObjectId.isValid(id)) throw new BadRequestError("ID inválido.");

  const project = await ProjectRepository.findById(id);
  if (!project) throw new NotFoundError("Projeto não encontrado.");
  if (project.status === "submitted") throw new ConflictError("Projeto já está submetido.");

  const payload: Record<string, unknown> = { status: "submitted", submissionDate: new Date() };
  if (updatedBy && Types.ObjectId.isValid(updatedBy)) {
    payload.updatedBy = new Types.ObjectId(updatedBy);
  }

  const updated = await ProjectRepository.updateById(id, payload as any);
  if (!updated) throw new NotFoundError("Projeto não encontrado.");
  return fmt(updated);
};

export const archiveProjectService = async (id: string, archivedBy?: string | null): Promise<Project> => {
  const archived = await ProjectRepository.setArchived(id, true, archivedBy);
  if (!archived) throw new NotFoundError("Projeto não encontrado.");
  return fmt(archived);
};

export const unarchiveProjectService = async (id: string, archivedBy?: string | null): Promise<Project> => {
  const unarchived = await ProjectRepository.setArchived(id, false, archivedBy);
  if (!unarchived) throw new NotFoundError("Projeto não encontrado.");
  return fmt(unarchived);
};

export const deleteProjectService = async (
  id: string,
  deletedBy?: string | null,
  hard = false,
): Promise<Project | null> => {
  if (!Types.ObjectId.isValid(id)) throw new BadRequestError("ID inválido.");

  if (hard) {
    const d = await ProjectRepository.deleteById(id);
    if (d) {
      const imageId = (d as any)?.image?.imageId;
      if (imageId) {
        try { await processImageService.deleteImage(imageId); } catch {}
      }
    }
    return d ? fmt(d) : null;
  }

  const d = await ProjectRepository.softDeleteById(id, deletedBy ?? null);
  if (!d) throw new NotFoundError("Projeto não encontrado.");

  const imageId = (d as any)?.image?.imageId;
  if (imageId) {
    try {
      await processImageService.deleteImage(imageId);
    } catch (err) {
      console.warn("(deleteProjectService) Falha ao deletar imagem do Cloudinary:", err);
    }
  }

  return fmt(d);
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
  return fmt(updated);
};

export const ProjectService = {
  createProjectService,
  getProjectByIdService,
  listProjectsService,
  updateProjectService,
  publishProjectService,
  archiveProjectService,
  unarchiveProjectService,
  deleteProjectService,
  linkDisciplineService,
};
