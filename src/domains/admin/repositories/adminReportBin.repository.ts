import { ReportModel } from "@domains/reports/models/report.model";
import { REPORT_TRASH_EXPIRING_SOON_DAYS, REPORT_TRASH_RETENTION_MS } from "@domains/reports/constants/reportTrash.constants";

const RESTORE_SET = { $set: { isDeleted: false, deletedAt: null, deletedBy: null } };
const BIN = { isDeleted: true } as const;

export const findBinReports = (query: Record<string, unknown>, skip: number, limit: number) =>
  ReportModel.find(query).sort({ deletedAt: -1 }).skip(skip).limit(limit).lean().exec();

export const countBinReports = (query: Record<string, unknown>) => ReportModel.countDocuments(query).exec();

/** Docs completos o bastante para a purga (id, arquivo no R2 e logo). */
export const findBinReportsByIds = (ids: string[]) =>
  ReportModel.find({ _id: { $in: ids }, ...BIN })
    .select("_id storageKey appearance")
    .lean()
    .exec();

export const findBinReportBatch = (limit: number) =>
  ReportModel.find(BIN).select("_id storageKey appearance").limit(limit).lean().exec();

export const restoreBinReportById = (id: string) =>
  ReportModel.findOneAndUpdate({ _id: id, ...BIN }, RESTORE_SET, { new: true }).lean().exec();

export const restoreBinReportsByIds = (ids: string[]) =>
  ReportModel.updateMany({ _id: { $in: ids }, ...BIN }, RESTORE_SET).exec();

export const restoreAllBinReports = () => ReportModel.updateMany(BIN, RESTORE_SET).exec();

/** Números do cabeçalho da lixeira: quantos, quanto espaço libera e quantos a purga automática leva em até 7 dias. */
export const getBinReportStats = async (now: Date = new Date()) => {
  const expiringBefore = new Date(
    now.getTime() - REPORT_TRASH_RETENTION_MS + REPORT_TRASH_EXPIRING_SOON_DAYS * 24 * 60 * 60 * 1000,
  );
  const [row] = await ReportModel.aggregate<{ count: number; kb: number; expiring: number }>([
    { $match: BIN },
    {
      $group: {
        _id: null,
        count: { $sum: 1 },
        kb: { $sum: { $ifNull: ["$fileSizeKb", 0] } },
        expiring: { $sum: { $cond: [{ $lte: ["$deletedAt", expiringBefore] }, 1, 0] } },
      },
    },
  ]);
  return { count: row?.count ?? 0, sizeKb: row?.kb ?? 0, expiringSoonCount: row?.expiring ?? 0 };
};
