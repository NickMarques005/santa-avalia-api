import {
  countBinReports,
  findBinReportBatch,
  findBinReports,
  findBinReportsByIds,
  getBinReportStats,
  restoreAllBinReports,
  restoreBinReportById,
  restoreBinReportsByIds,
} from "../repositories/adminReportBin.repository";
import { buildBinReportQuery } from "../helpers/adminReportQuery.helpers";
import { findUserIdsBySearch, mapToAdminReportItems, mapToBinReportItems } from "../helpers/adminReport.helpers";
import { calcSkip, clampLimit } from "../helpers/adminUser.helpers";
import { ADMIN_REPORT_MAX_PAGE_LIMIT, ADMIN_REPORT_PURGE_BATCH } from "../constants/adminReport.constants";
import type { ListBinReportsQueryDto } from "../dtos/request/adminReport.dto";
import type {
  AdminReportBinStatsResponseDto,
  AdminReportItemResponseDto,
  ListBinReportsResponseDto,
} from "../dtos/response/adminReport.dto";
import { purgeReports } from "@domains/reports/services/reportPurge.service";
import { NotFoundError } from "@utils/errors";

const listBinReports = async (query: ListBinReportsQueryDto): Promise<ListBinReportsResponseDto> => {
  const page = Math.max(1, query.page);
  const limit = clampLimit(query.limit, ADMIN_REPORT_MAX_PAGE_LIMIT);
  const searchCreatorIds = await findUserIdsBySearch(query.search);
  const filter = buildBinReportQuery({ ...query, searchCreatorIds });

  const [docs, total] = await Promise.all([
    findBinReports(filter, calcSkip(page, limit), limit),
    countBinReports(filter),
  ]);

  return {
    reports: await mapToBinReportItems(docs),
    meta: { total, page, limit, totalPages: Math.ceil(total / limit) },
  };
};

const getBinStats = (): Promise<AdminReportBinStatsResponseDto> => getBinReportStats();

const restoreReport = async (id: string): Promise<AdminReportItemResponseDto> => {
  const restored = await restoreBinReportById(id);
  if (!restored) throw new NotFoundError("Relatório não encontrado na lixeira.");

  const [item] = await mapToAdminReportItems([restored]);
  return item;
};

const restoreManyReports = async (ids: string[]): Promise<{ restoredCount: number; notFoundIds: string[] }> => {
  const existing = await findBinReportsByIds(ids);
  const foundIds = existing.map((r: any) => String(r._id));
  const foundSet = new Set(foundIds);

  if (foundIds.length > 0) await restoreBinReportsByIds(foundIds);
  return { restoredCount: foundIds.length, notFoundIds: ids.filter((id) => !foundSet.has(id)) };
};

const restoreAllReports = async (): Promise<{ restoredCount: number }> => {
  const result = await restoreAllBinReports();
  return { restoredCount: result.modifiedCount };
};

const permanentDeleteReport = async (id: string): Promise<void> => {
  const [report] = await findBinReportsByIds([id]);
  if (!report) throw new NotFoundError("Relatório não encontrado na lixeira.");
  await purgeReports([report]);
};

const permanentDeleteManyReports = async (ids: string[]): Promise<{ deletedCount: number; notFoundIds: string[] }> => {
  const existing = await findBinReportsByIds(ids);
  const foundSet = new Set(existing.map((r: any) => String(r._id)));
  const deletedCount = await purgeReports(existing);
  return { deletedCount, notFoundIds: ids.filter((id) => !foundSet.has(id)) };
};

/** Esvazia a lixeira em blocos (apaga o arquivo de cada um no R2, então não carrega tudo de uma vez). */
const emptyBin = async (): Promise<{ deletedCount: number }> => {
  let deletedCount = 0;
  for (;;) {
    const batch = await findBinReportBatch(ADMIN_REPORT_PURGE_BATCH);
    if (batch.length === 0) break;
    const deleted = await purgeReports(batch);
    deletedCount += deleted;
    if (deleted === 0) break;
  }
  return { deletedCount };
};

export const adminReportBinService = {
  listBinReports,
  getBinStats,
  restoreReport,
  restoreManyReports,
  restoreAllReports,
  permanentDeleteReport,
  permanentDeleteManyReports,
  emptyBin,
};
