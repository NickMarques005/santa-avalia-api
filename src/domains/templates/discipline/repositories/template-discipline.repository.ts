
import { TemplateDisciplineDocument } from "@app-types/models/template.model.types";
import { FilterQuery } from "mongoose";
import { TemplateDisciplineModel } from "../models/template-discipline.model";

type FindOpts = {
  search?: string;
  templateType?: string | null;
  tags?: string[] | null;
  includeArchived?: boolean;
  includeDeleted?: boolean;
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

export const buildListQuery = (opts: FindOpts): FilterQuery<TemplateDisciplineDocument> => {
  const { search, templateType, tags, includeArchived = false, includeDeleted = false } = opts;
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

  return q;
};

export const findTemplatesPaged = async ({ search, templateType, tags, includeArchived, includeDeleted, skip = 0, limit = 20 }: FindOpts) => {
  const q = buildListQuery({ search, templateType, tags, includeArchived, includeDeleted });
  const docs = await TemplateDisciplineModel.find(q)
    .sort({ createdAt: -1 })
    .skip(skip)
    .limit(limit)
    .lean();
  return docs;
};

export const countTemplates = async ({ search, templateType, tags, includeArchived, includeDeleted }: FindOpts) => {
  const q = buildListQuery({ search, templateType, tags, includeArchived, includeDeleted });
  return TemplateDisciplineModel.countDocuments(q).exec();
};

/** Updates */
export const updateTemplateById = (id: string, updates: Partial<TemplateDisciplineDocument>) =>
  TemplateDisciplineModel.findByIdAndUpdate(id, { $set: updates }, { new: true });

export const incrementUsage = (id: string) =>
  TemplateDisciplineModel.findByIdAndUpdate(id, { $inc: { usageCount: 1 } }, { new: true });

/** Archive / Unarchive */
export const archiveTemplateById = (id: string, archivedBy?: string, reason?: string) =>
  TemplateDisciplineModel.findByIdAndUpdate(
    id,
    { $set: { isArchived: true, isActive: false, archivedAt: new Date(), archivedBy: archivedBy || null, archiveReason: reason || null } },
    { new: true }
  );

export const unarchiveTemplateById = (id: string) =>
  TemplateDisciplineModel.findByIdAndUpdate(
    id,
    { $set: { isArchived: false, isActive: true }, $unset: { archivedAt: "", archivedBy: "", archiveReason: "" } },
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

export const TemplateDisciplineRepository = {
  createTemplate,
  findTemplateById,
  findTemplateByIdLean,
  findTemplateByName,
  findTemplatesPaged,
  countTemplates,
  updateTemplateById,
  incrementUsage,
  archiveTemplateById,
  unarchiveTemplateById,
  softDeleteTemplateById,
  hardDeleteTemplateById,
};
