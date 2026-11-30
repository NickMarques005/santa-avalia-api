import { FormTemplateDocument, IFormTemplate } from "@domains/templates/form/models/formTemplate.model.types";
import { FormTemplateModel } from "../models/formTemplate.model";
import { FilterQuery, Types } from "mongoose";
import { mapTemplateSortToDatabase } from "@domains/templates/shared/mapTemplateSortToDatabase";

export const createFormTemplate = async (
  payload: Partial<IFormTemplate> & { createdBy?: Types.ObjectId | null },
) => FormTemplateModel.create(payload);

export const findFormTemplateById = (id: string) =>
  FormTemplateModel.findById(id).where({ isDeleted: false });

export const findFormTemplateByIdLean = (id: string) =>
  FormTemplateModel.findById(id).where({ isDeleted: false }).lean();

type FindOpts = {
  search?: string;
  tags?: string[] | null;
  requesterId?: string | null;
  isAdmin?: boolean;
  includeArchived?: boolean;
  /** "mine" restringe a query a ownerId === requesterId, independente de visibility. */
  ownership?: "mine" | "all" | null;
  sort?: string | null;
  skip?: number;
  limit?: number;
};

/**
 * `shared`/`global` visíveis a qualquer requester autenticado; `personal` só
 * ao próprio dono. Admin enxerga tudo (sem filtro de visibility). Mesmo
 * padrão de buildListQuery (template-discipline.repository.ts).
 */
const buildVisibilityQuery = ({ search = "", tags, requesterId, isAdmin = false, includeArchived = false, ownership }: FindOpts): FilterQuery<FormTemplateDocument> => {
  const query: FilterQuery<FormTemplateDocument> = { isDeleted: false };
  if (!includeArchived) query.isArchived = false;

  if (tags && tags.length > 0) query.tags = { $all: tags };

  // "mine" é um escopo de posse — sobrepõe o filtro automático de
  // visibilidade (não é "shared/global + meus personal", é só "meus",
  // independente de visibility). Sem requesterId não há "mine" possível.
  if (ownership === "mine" && requesterId) {
    query.ownerId = requesterId;
  } else if (!isAdmin) {
    query.$or = requesterId
      ? [{ visibility: { $in: ["shared", "global"] } }, { visibility: "personal", ownerId: requesterId }]
      : [{ visibility: { $in: ["shared", "global"] } }];
  }

  if (search.trim().length > 0) {
    const escaped = search.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const re = new RegExp("^" + escaped, "i");
    query.title = re;
  }

  return query;
};

export const findFormTemplates = async (opts: FindOpts) => {
  const query = buildVisibilityQuery(opts);
  return FormTemplateModel.find(query)
    .sort(mapTemplateSortToDatabase(opts.sort ?? undefined, "title") ?? { usageCount: -1 })
    .skip(opts.skip ?? 0)
    .limit(opts.limit ?? 20)
    .lean();
};

export const countFormTemplates = async (opts: FindOpts) => {
  const query = buildVisibilityQuery(opts);
  return FormTemplateModel.countDocuments(query).exec();
};

/** Só seções/título dos templates pedidos, respeitando a mesma visibilidade da listagem (Importar Questões). */
export const findFormTemplateItemsForImport = (ids: string[], opts: Pick<FindOpts, "requesterId" | "isAdmin">) =>
  FormTemplateModel.find({ ...buildVisibilityQuery({ ...opts, includeArchived: true }), _id: { $in: ids } })
    .select("_id title description sections")
    .lean();

export const updateFormTemplateById = (
  id: string,
  updates: Partial<IFormTemplate> & { updatedBy?: Types.ObjectId | null },
) => FormTemplateModel.findByIdAndUpdate(id, { $set: updates }, { new: true });

/** Quantos templates de form foram usados (`lastUsedAt`) desde `since` — base de `popularTemplatesThisWeekCount` no Form Builder overview. */
export const countRecentlyUsedFormTemplates = (since: Date) =>
  FormTemplateModel.countDocuments({ isDeleted: false, lastUsedAt: { $gte: since } }).exec();

/** Top N por `lastUsedAt` (nunca usados ficam de fora) — base do slider "Usados recentemente" da biblioteca. Mesma visibilidade de findFormTemplates. */
export const findRecentlyUsedFormTemplates = (opts: Pick<FindOpts, "requesterId" | "isAdmin"> & { limit?: number }) => {
  const query = buildVisibilityQuery(opts);
  query.lastUsedAt = { $ne: null };
  return FormTemplateModel.find(query)
    .sort({ lastUsedAt: -1 })
    .limit(opts.limit ?? 25)
    .lean();
};

export const incrementFormTemplateUsage = (id: string) =>
  FormTemplateModel.findByIdAndUpdate(
    id,
    { $inc: { usageCount: 1 }, $set: { lastUsedAt: new Date() } },
    { new: true },
  );

export const archiveFormTemplateById = (id: string, archivedBy?: string) =>
  FormTemplateModel.findByIdAndUpdate(
    id,
    { $set: { isArchived: true, isActive: false, archivedAt: new Date(), archivedBy: archivedBy || null } },
    { new: true },
  );

export const unarchiveFormTemplateById = (id: string) =>
  FormTemplateModel.findByIdAndUpdate(
    id,
    { $set: { isArchived: false, isActive: true }, $unset: { archivedAt: "", archivedBy: "" } },
    { new: true },
  );

export const softDeleteFormTemplateById = (id: string, deletedBy?: Types.ObjectId | null) =>
  FormTemplateModel.findByIdAndUpdate(
    id,
    { $set: { isDeleted: true, deletedAt: new Date(), deletedBy: deletedBy ?? null } },
    { new: true },
  );

export const hardDeleteFormTemplateById = (id: string) => FormTemplateModel.findByIdAndDelete(id);

export const FormTemplateRepository = {
  create: createFormTemplate,
  findById: findFormTemplateById,
  findByIdLean: findFormTemplateByIdLean,
  findPaged: findFormTemplates,
  findItemsForImport: findFormTemplateItemsForImport,
  count: countFormTemplates,
  updateById: updateFormTemplateById,
  incrementUsage: incrementFormTemplateUsage,
  countRecentlyUsed: countRecentlyUsedFormTemplates,
  findRecentlyUsed: findRecentlyUsedFormTemplates,
  archiveById: archiveFormTemplateById,
  unarchiveById: unarchiveFormTemplateById,
  softDeleteById: softDeleteFormTemplateById,
  hardDeleteById: hardDeleteFormTemplateById,
};
