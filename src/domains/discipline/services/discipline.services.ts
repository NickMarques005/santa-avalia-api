import { IDiscipline } from "@app-types/models/discipline.model";
import { Discipline } from "@app-types/features/discipline/discipline.types";
import { DisciplineRepository } from "../repositories/discipline.repository";
import { ConflictError, NotFoundError } from "@utils/errors";
import { TemplateDisciplineModel } from "@domains/templates/discipline/models/template-discipline.model";
import formatEntityId from "@utils/helpers/format/formatEntityId.helpers";
import { processImageService } from "@resources/cloudinary/services/processImageService";
import { TEMP_FOLDER } from "@app-types/storage/storagePaths.types";

const fmt = <T = Discipline>(doc: unknown): T =>
  formatEntityId(doc, { removeV: true, dateToIso: true, deep: true }) as T;

type CreateOpts = {
  name: string;
  description?: string;
  eventId?: string | null;
  templateId?: string;
  createdBy?: string | null;
  image?: { url: string; imageId: string | null } | null;
};

type ListOpts = {
  search?: string;
  eventId?: string | null;
  page?: number;
  limit?: number;
};

type ListResult = {
  items: Discipline[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
};

/**
 * Cria disciplina.
 * Evita duplicidade por (eventId + name).
 * Se templateId informado, cria snapshot resumido do template.
 */
export const createDisciplineService = async (opts: CreateOpts): Promise<Discipline> => {
  const { name, eventId = null, templateId, createdBy = null, description = "" } = opts;

  const existing = await DisciplineRepository.findByNameAndEvent(name, eventId ?? undefined);
  if (existing) throw new ConflictError("Disciplina com esse nome já existe para este evento.");

  let disciplineImage = opts.image ?? null;
  if (disciplineImage?.imageId?.startsWith(`${TEMP_FOLDER}/`)) {
    const moved = await processImageService.moveImageFromTemp(disciplineImage.imageId, "discipline");
    disciplineImage = { url: moved.newUrl, imageId: moved.newPublicId };
  }

  const payload: Partial<IDiscipline> & { createdBy?: string | null } = {
    name,
    description,
    eventId: eventId || null,
    image: disciplineImage,
    createdBy,
  };

  if (templateId) {
    const tpl = await TemplateDisciplineModel.findById(templateId).lean();
    if (tpl) {
      payload.templateId = templateId;
      payload.templateVersion = tpl.version || 1;
      payload.templateSnapshot = { id: tpl._id?.toString?.(), name: tpl.name, version: tpl.version };
    } else {
      payload.templateId = templateId;
    }
  }

  const created = await DisciplineRepository.create(payload);
  return fmt(created);
};

/** Lista com paginação */
export const listDisciplinesService = async ({
  search = "",
  eventId = null,
  page = 1,
  limit = 10,
}: ListOpts): Promise<ListResult> => {
  const skip = (page - 1) * limit;
  const [rawItems, total] = await Promise.all([
    DisciplineRepository.findPaged({ search, eventId, skip, limit }),
    DisciplineRepository.count({ search, eventId }),
  ]);
  return {
    items: rawItems.map((d) => fmt(d)),
    total,
    page,
    limit,
    totalPages: Math.ceil(total / limit),
  };
};

/** Recupera disciplina por id */
export const getDisciplineByIdService = async (id: string): Promise<Discipline> => {
  const found = await DisciplineRepository.findById(id);
  if (!found) throw new NotFoundError("Disciplina não encontrada.");
  return fmt(found);
};

/** Atualiza disciplina */
export const updateDisciplineService = async (
  id: string,
  updates: Partial<Pick<IDiscipline, "name" | "description" | "image">>,
  updatedBy?: string,
): Promise<Discipline> => {
  let newImage = updates.image;
  if (newImage?.imageId?.startsWith(`${TEMP_FOLDER}/`)) {
    const current = await DisciplineRepository.findById(id);
    const oldImageId = current?.image?.imageId ?? null;

    const moved = await processImageService.moveImageFromTemp(newImage.imageId, "discipline");
    newImage = { url: moved.newUrl, imageId: moved.newPublicId };
    updates = { ...updates, image: newImage };

    if (oldImageId && oldImageId !== moved.newPublicId) {
      try {
        await processImageService.deleteImage(oldImageId);
      } catch (err) {
        console.warn("(updateDisciplineService) Falha ao deletar imagem antiga do Cloudinary:", err);
      }
    }
  }

  const updated = await DisciplineRepository.updateById(id, { ...updates, updatedBy });
  if (!updated) throw new NotFoundError("Disciplina não encontrada.");
  return fmt(updated);
};

/** Remove (soft-delete por padrão, hard se flag) */
export const deleteDisciplineService = async (
  id: string,
  deletedBy?: string,
  hard = false,
): Promise<Discipline | null> => {
  if (hard) {
    const deleted = await DisciplineRepository.hardDeleteById(id);
    return deleted ? fmt(deleted) : null;
  }
  const deleted = await DisciplineRepository.softDeleteById(id, deletedBy);
  if (!deleted) throw new NotFoundError("Disciplina não encontrada.");
  return fmt(deleted);
};

export const DisciplineService = {
  createDisciplineService,
  listDisciplinesService,
  getDisciplineByIdService,
  updateDisciplineService,
  deleteDisciplineService,
};
