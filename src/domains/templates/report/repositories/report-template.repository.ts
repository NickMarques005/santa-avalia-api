import { FilterQuery, Types } from "mongoose";
import { IReportTemplate, ReportTemplateDocument } from "@app-types/models/reportTemplate.model.types";
import { ReportContext, ReportFormatType, ReportType } from "@app-types/models/report.model.types";
import { REPORT_CONTEXT_QUERY } from "@domains/reports/repositories/report.repository";
import { ReportTemplateModel } from "../models/report-template.model";
import { mapTemplateSortToDatabase } from "@domains/templates/shared/mapTemplateSortToDatabase";

export const createReportTemplate = async (payload: Partial<IReportTemplate> & { createdBy?: Types.ObjectId | null }) =>
  ReportTemplateModel.create(payload);

export const findReportTemplateById = (id: string) => ReportTemplateModel.findById(id).where({ isDeleted: false });

export const findReportTemplateByIdLean = (id: string) =>
  ReportTemplateModel.findById(id).where({ isDeleted: false }).lean();

type FindOpts = {
  search?: string;
  tags?: string[] | null;
  context?: ReportContext | null;
  reportType?: ReportType | null;
  format?: ReportFormatType | null;
  requesterId?: string | null;
  isAdmin?: boolean;
  includeArchived?: boolean;
  /** "mine" restringe a query a ownerId === requesterId, independente de visibility. */
  ownership?: "mine" | "all" | null;
  sort?: string | null;
  skip?: number;
  limit?: number;
};

/** Mesma regra de visibilidade de form/discipline templates (RDN de Templates 4.2). */
const buildListQuery = ({
  search = "",
  tags,
  context,
  reportType,
  format,
  requesterId,
  isAdmin = false,
  includeArchived = false,
  ownership,
}: FindOpts): FilterQuery<ReportTemplateDocument> => {
  const query: FilterQuery<ReportTemplateDocument> = { isDeleted: false };
  if (!includeArchived) query.isArchived = false;

  if (tags && tags.length > 0) query.tags = { $all: tags };
  if (context) Object.assign(query, REPORT_CONTEXT_QUERY[context]);
  if (reportType) query.reportType = reportType;
  if (format) query.format = format;

  if (ownership === "mine" && requesterId) {
    query.ownerId = requesterId;
  } else if (!isAdmin) {
    query.$or = requesterId
      ? [{ visibility: { $in: ["shared", "global"] } }, { visibility: "personal", ownerId: requesterId }]
      : [{ visibility: { $in: ["shared", "global"] } }];
  }

  if (search.trim().length > 0) {
    const escaped = search.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    query.title = new RegExp("^" + escaped, "i");
  }

  return query;
};

export const findReportTemplates = async (opts: FindOpts) =>
  ReportTemplateModel.find(buildListQuery(opts))
    .sort(mapTemplateSortToDatabase(opts.sort ?? undefined, "title") ?? { usageCount: -1, _id: -1 })
    .skip(opts.skip ?? 0)
    .limit(opts.limit ?? 20)
    .lean();

export const countReportTemplates = (opts: FindOpts) => ReportTemplateModel.countDocuments(buildListQuery(opts)).exec();

export const updateReportTemplateById = (
  id: string,
  updates: Partial<IReportTemplate> & { updatedBy?: Types.ObjectId | null },
) => ReportTemplateModel.findByIdAndUpdate(id, { $set: updates }, { new: true });

/** Top N por `lastUsedAt` (nunca usados ficam de fora) — base do slider "Usados recentemente". */
export const findRecentlyUsedReportTemplates = (opts: Pick<FindOpts, "requesterId" | "isAdmin"> & { limit?: number }) => {
  const query = buildListQuery(opts);
  query.lastUsedAt = { $ne: null };
  return ReportTemplateModel.find(query)
    .sort({ lastUsedAt: -1 })
    .limit(opts.limit ?? 25)
    .lean();
};

export const incrementReportTemplateUsage = (id: string) =>
  ReportTemplateModel.findByIdAndUpdate(id, { $inc: { usageCount: 1 }, $set: { lastUsedAt: new Date() } }, { new: true });

export const archiveReportTemplateById = (id: string, archivedBy?: string) =>
  ReportTemplateModel.findByIdAndUpdate(
    id,
    { $set: { isArchived: true, isActive: false, archivedAt: new Date(), archivedBy: archivedBy || null } },
    { new: true },
  );

export const unarchiveReportTemplateById = (id: string) =>
  ReportTemplateModel.findByIdAndUpdate(
    id,
    { $set: { isArchived: false, isActive: true }, $unset: { archivedAt: "", archivedBy: "" } },
    { new: true },
  );

export const softDeleteReportTemplateById = (id: string, deletedBy?: Types.ObjectId | null) =>
  ReportTemplateModel.findByIdAndUpdate(
    id,
    { $set: { isDeleted: true, deletedAt: new Date(), deletedBy: deletedBy ?? null } },
    { new: true },
  );

export const hardDeleteReportTemplateById = (id: string) => ReportTemplateModel.findByIdAndDelete(id);

export const ReportTemplateRepository = {
  create: createReportTemplate,
  findById: findReportTemplateById,
  findByIdLean: findReportTemplateByIdLean,
  findPaged: findReportTemplates,
  count: countReportTemplates,
  updateById: updateReportTemplateById,
  incrementUsage: incrementReportTemplateUsage,
  findRecentlyUsed: findRecentlyUsedReportTemplates,
  archiveById: archiveReportTemplateById,
  unarchiveById: unarchiveReportTemplateById,
  softDeleteById: softDeleteReportTemplateById,
  hardDeleteById: hardDeleteReportTemplateById,
};
