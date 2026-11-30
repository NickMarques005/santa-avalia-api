
import { TemplateDisciplineDocument } from "@domains/templates/discipline/models/templateDiscipline.model.types";
import { FilterQuery } from "mongoose";
import { TemplateDisciplineModel } from "../models/templateDiscipline.model";
import { mapTemplateSortToDatabase } from "@domains/templates/shared/mapTemplateSortToDatabase";

type FindOpts = {
  search?: string;
  templateType?: string | null;
  tags?: string[] | null;
  includeArchived?: boolean;
  includeDeleted?: boolean;
  /** _id do Mongo do requester (já resolvido) — filtra `personal` de terceiros. */
  requesterId?: string | null;
  isAdmin?: boolean;
  /** "mine" restringe a query a ownerId === requesterId, independente de visibility. */
  ownership?: "mine" | "all" | null;
  sort?: string | null;
  skip?: number;
  limit?: number;
};

/** Create */
export const createTemplate = async (payload: Partial<TemplateDisciplineDocument>) => {
  const doc = await TemplateDisciplineModel.create(payload);
  return doc;
};

/** Finders */
export const findTemplateById = (id: string) =>
  TemplateDisciplineModel.findById(id).where({ isDeleted: false });

export const findTemplateByIdLean = (id: string) =>
  TemplateDisciplineModel.findById(id).where({ isDeleted: false }).lean();

export const findTemplateByName = (name: string) =>
  TemplateDisciplineModel.findOne({ name, isDeleted: false }).exec();

/**
 * `shared`/`global` são visíveis a qualquer requester autenticado; `personal`
 * só ao próprio dono. Admin enxerga tudo (sem filtro de visibility).
 */
export const buildListQuery = (opts: FindOpts): FilterQuery<TemplateDisciplineDocument> => {
  const { search, templateType, tags, includeArchived = false, includeDeleted = false, requesterId, isAdmin = false, ownership } = opts;
  const q: any = {};

  if (!includeDeleted) q.isDeleted = false;
  if (!includeArchived) q.isArchived = false;

  if (templateType) q.templateType = templateType;

  if (tags && tags.length > 0) q.tags = { $all: tags };

  if (search && search.trim().length > 0) {
    const escaped = search.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const re = new RegExp("^" + escaped, "i");
    q.name = re;
  }

  // "mine" é um escopo de posse — sobrepõe o filtro automático de
  // visibilidade (não é "shared/global + meus personal", é só "meus",
  // independente de visibility). Sem requesterId não há "mine" possível.
  if (ownership === "mine" && requesterId) {
    q.ownerId = requesterId;
  } else if (!isAdmin) {
    q.$or = requesterId
      ? [{ visibility: { $in: ["shared", "global"] } }, { visibility: "personal", ownerId: requesterId }]
      : [{ visibility: { $in: ["shared", "global"] } }];
  }

  return q;
};

export const findTemplatesPaged = async ({ search, templateType, tags, includeArchived, includeDeleted, requesterId, isAdmin, ownership, sort, skip = 0, limit = 20 }: FindOpts) => {
  const q = buildListQuery({ search, templateType, tags, includeArchived, includeDeleted, requesterId, isAdmin, ownership });
  const docs = await TemplateDisciplineModel.find(q)
    .sort(mapTemplateSortToDatabase(sort ?? undefined) ?? { createdAt: -1 })
    .skip(skip)
    .limit(limit)
    .lean();
  return docs;
};

export const countTemplates = async ({ search, templateType, tags, includeArchived, includeDeleted, requesterId, isAdmin, ownership }: FindOpts) => {
  const q = buildListQuery({ search, templateType, tags, includeArchived, includeDeleted, requesterId, isAdmin, ownership });
  return TemplateDisciplineModel.countDocuments(q).exec();
};

/** Top N por `lastUsedAt` (nunca usados ficam de fora) — base do slider "Usados recentemente" da biblioteca. Mesma visibilidade de findTemplatesPaged. */
export const findRecentlyUsedTemplates = ({ requesterId, isAdmin, limit = 25 }: Pick<FindOpts, "requesterId" | "isAdmin"> & { limit?: number }) => {
  const q = buildListQuery({ requesterId, isAdmin });
  q.lastUsedAt = { $ne: null };
  return TemplateDisciplineModel.find(q).sort({ lastUsedAt: -1 }).limit(limit).lean();
};

/** Updates */
export const updateTemplateById = (id: string, updates: Partial<TemplateDisciplineDocument>) =>
  TemplateDisciplineModel.findByIdAndUpdate(id, { $set: updates }, { new: true });

export const incrementUsage = (id: string) =>
  TemplateDisciplineModel.findByIdAndUpdate(
    id,
    { $inc: { usageCount: 1 }, $set: { lastUsedAt: new Date() } },
    { new: true },
  );

/** Archive / Unarchive */
export const archiveTemplateById = (id: string, archivedBy?: string) =>
  TemplateDisciplineModel.findByIdAndUpdate(
    id,
    { $set: { isArchived: true, isActive: false, archivedAt: new Date(), archivedBy: archivedBy || null } },
    { new: true }
  );

export const unarchiveTemplateById = (id: string) =>
  TemplateDisciplineModel.findByIdAndUpdate(
    id,
    { $set: { isArchived: false, isActive: true }, $unset: { archivedAt: "", archivedBy: "" } },
    { new: true }
  );

/** Soft / Hard delete */
export const softDeleteTemplateById = (id: string, deletedBy?: string) =>
  TemplateDisciplineModel.findByIdAndUpdate(
    id,
    { $set: { isDeleted: true, deletedAt: new Date(), deletedBy: deletedBy || null } },
    { new: true }
  );

export const hardDeleteTemplateById = (id: string) => TemplateDisciplineModel.findByIdAndDelete(id);

/** Inclui templates excluídos (quem chama decide o que fazer). */
export const findTemplateByIdAnyStateLean = (id: string) => TemplateDisciplineModel.findById(id).lean().exec();

export const TemplateDisciplineRepository = {
  findTemplateByIdAnyStateLean,
  createTemplate,
  findTemplateById,
  findTemplateByIdLean,
  findTemplateByName,
  findTemplatesPaged,
  countTemplates,
  findRecentlyUsedTemplates,
  updateTemplateById,
  incrementUsage,
  archiveTemplateById,
  unarchiveTemplateById,
  softDeleteTemplateById,
  hardDeleteTemplateById,
};
