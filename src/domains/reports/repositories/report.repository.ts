import { Types } from "mongoose";
import { ReportModel } from "../models/report.model";
import { IReport, ReportStatus } from "@app-types/models/report.model.types";

export const createReport = (payload: Partial<IReport> & { createdBy?: Types.ObjectId | null }) =>
    ReportModel.create(payload);

export const findReportById = (id: string) => ReportModel.findById(id);

export const REPORT_LIST_SORTS = ["date_desc", "date_asc", "name_asc", "name_desc"] as const;
export type ReportListSort = (typeof REPORT_LIST_SORTS)[number];

const REPORT_SORT_QUERY: Record<ReportListSort, Record<string, 1 | -1>> = {
    date_desc: { createdAt: -1 },
    date_asc: { createdAt: 1 },
    name_asc: { title: 1, createdAt: -1 },
    name_desc: { title: -1, createdAt: -1 },
};

export interface FindReportsPagedOpts {
    eventId?: string;
    createdBy?: string;
    status?: ReportStatus;
    type?: string;
    /** Busca por trecho do título (case-insensitive). */
    search?: string;
    sort?: ReportListSort;
    persistedOnly?: boolean;
    page: number;
    limit: number;
}

/** Lista `persisted` do usuário/eventos que ele tem acesso (RDN §12 — GET /reports). */
export const findReportsPaged = async (opts: FindReportsPagedOpts) => {
    const query: Record<string, unknown> = {};
    if (opts.eventId) query.eventId = opts.eventId;
    if (opts.createdBy) query.createdBy = opts.createdBy;
    if (opts.type) query.type = opts.type;
    const search = opts.search?.trim();
    if (search) query.title = { $regex: search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), $options: "i" };
    query.status = opts.status ?? (opts.persistedOnly ? "persisted" : { $ne: undefined });

    const skip = (opts.page - 1) * opts.limit;
    const [items, total] = await Promise.all([
        ReportModel.find(query).sort(REPORT_SORT_QUERY[opts.sort ?? "date_desc"]).collation({ locale: "pt", strength: 2 }).skip(skip).limit(opts.limit).lean().exec(),
        ReportModel.countDocuments(query).exec(),
    ]);
    return { items, total, page: opts.page, limit: opts.limit, totalPages: Math.ceil(total / opts.limit) };
};

export const updateReportStatus = (
    id: string,
    updates: Partial<Pick<IReport, "status" | "storageKey" | "fileSizeKb" | "errorMessage" | "expiresAt" | "appearance">>,
) => ReportModel.findByIdAndUpdate(id, { $set: updates }, { new: true }).exec();

export const markReportDownloaded = (id: string) =>
    ReportModel.findByIdAndUpdate(id, { $set: { lastDownloadedAt: new Date() } }, { new: true }).exec();

export const deleteReportById = (id: string) => ReportModel.findByIdAndDelete(id).exec();

/** `cleanup-ephemeral-reports` — efêmeros com TTL de 1h vencido (RDN §13). */
export const findExpiredEphemeralReports = (now: Date) =>
    ReportModel.find({ status: "ready", expiresAt: { $lte: now } }).exec();

/** `cleanup-expired-report-records` — registros `expired` há mais de N dias (RDN §13). */
export const findStaleExpiredReports = (olderThan: Date) =>
    ReportModel.find({ status: "expired", updatedAt: { $lte: olderThan } }).lean().exec();

export const deleteReportsByIds = (ids: Types.ObjectId[]) => ReportModel.deleteMany({ _id: { $in: ids } }).exec();

/** Agregações do painel admin (RDN §14) — contagem por tipo/status + storage total. */
export const getAdminReportStats = async () => {
    const [byTypeAndStatus, storage, scheduleCount] = await Promise.all([
        ReportModel.aggregate([{ $group: { _id: { type: "$type", status: "$status" }, count: { $sum: 1 } } }]),
        ReportModel.aggregate([
            { $match: { status: "persisted" } },
            { $group: { _id: null, totalKb: { $sum: "$fileSizeKb" }, count: { $sum: 1 } } },
        ]),
        ReportModel.countDocuments({}),
    ]);
    return {
        byTypeAndStatus: byTypeAndStatus as { _id: { type: string; status: string }; count: number }[],
        storageTotalKb: storage[0]?.totalKb ?? 0,
        persistedCount: storage[0]?.count ?? 0,
        totalCount: scheduleCount,
    };
};
