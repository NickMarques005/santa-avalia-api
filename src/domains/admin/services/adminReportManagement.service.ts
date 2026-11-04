import {
  countAdminReports,
  findActiveReportIds,
  findAdminReports,
  findReportFilterFacets,
  findReportIdsWithActiveShares,
  findTrashableReportIds,
  getAdminReportStats,
  reopenFailedReport,
  revokeActiveSharesByReportIds,
  trashReportsByIds,
} from "../repositories/adminReportManagement.repository";
import { buildAdminReportQuery } from "../helpers/adminReportQuery.helpers";
import { findUserIdsBySearch, mapToAdminReportItems } from "../helpers/adminReport.helpers";
import { calcSkip, clampLimit } from "../helpers/adminUser.helpers";
import {
  ADMIN_REPORT_MAX_PAGE_LIMIT,
  ADMIN_REPORT_SERIES_DAYS,
  ADMIN_REPORT_TIMEZONE,
} from "../constants/adminReport.constants";
import type { ListAdminReportsQueryDto } from "../dtos/request/adminReport.dto";
import type {
  AdminReportFilterOptionsResponseDto,
  AdminReportItemResponseDto,
  AdminReportSeriesPoint,
  AdminReportStatsResponseDto,
  ListAdminReportsResponseDto,
} from "../dtos/response/adminReport.dto";
import { deleteReportService } from "@domains/reports/services/reportStatus.service";
import { emitReportUpdate } from "@domains/reports/helpers/emitReportUpdate.helper";
import { enqueueGenerateReportJob } from "@resources/queues/workers/reports/generateReport/generateReport.job";
import { findUsersByIdsLean } from "@domains/users/repositories/user.repository";
import { resolveUserObjectId } from "@utils/helpers/user/resolveUserObjectId.helper";
import { NotFoundError } from "@utils/errors";

const DAY_MS = 24 * 60 * 60 * 1000;
const dayKeyFormatter = new Intl.DateTimeFormat("en-CA", { timeZone: ADMIN_REPORT_TIMEZONE });

const listReports = async (query: ListAdminReportsQueryDto): Promise<ListAdminReportsResponseDto> => {
  const page = Math.max(1, query.page);
  const limit = clampLimit(query.limit, ADMIN_REPORT_MAX_PAGE_LIMIT);

  const [searchCreatorIds, sharedReportIds] = await Promise.all([
    findUserIdsBySearch(query.search),
    query.sharedOnly ? findReportIdsWithActiveShares() : undefined,
  ]);
  const filter = buildAdminReportQuery({ ...query, searchCreatorIds, sharedReportIds });

  const [docs, total] = await Promise.all([
    findAdminReports(filter, query.sort, calcSkip(page, limit), limit),
    countAdminReports(filter),
  ]);

  return {
    reports: await mapToAdminReportItems(docs),
    meta: { total, page, limit, totalPages: Math.ceil(total / limit) },
  };
};

/** Série diária dos últimos 30 dias, com zero nos dias sem relatório (o gráfico precisa do eixo contínuo). */
const fillSeries = (
  rows: { _id: { day: string; origin: "manual" | "scheduled" | "auto" }; n: number }[],
  now: Date,
): AdminReportSeriesPoint[] => {
  const byDay = new Map<string, AdminReportSeriesPoint>();
  for (let i = ADMIN_REPORT_SERIES_DAYS - 1; i >= 0; i--) {
    const date = dayKeyFormatter.format(new Date(now.getTime() - i * DAY_MS));
    byDay.set(date, { date, manual: 0, scheduled: 0, auto: 0 });
  }
  for (const row of rows) {
    const point = byDay.get(row._id.day);
    if (point) point[row._id.origin] += row.n;
  }
  return Array.from(byDay.values());
};

const toRecord = (rows: { _id: string; n: number }[] = []) => Object.fromEntries(rows.map((r) => [r._id, r.n]));

const getStats = async (): Promise<AdminReportStatsResponseDto> => {
  const now = new Date();
  const { row, activeShares, activeSchedules, trash } = await getAdminReportStats(now);

  const stuck = row?.stuck[0]?.n ?? 0;
  const failed = row?.failed[0]?.n ?? 0;
  const byOrigin = toRecord(row?.byOrigin);
  const series = fillSeries(row?.series ?? [], now);

  return {
    total: row?.total[0]?.n ?? 0,
    persisted: row?.persisted[0]?.n ?? 0,
    failed,
    inProgress: row?.inProgress[0]?.n ?? 0,
    stuck,
    attention: failed + stuck,
    storageKb: row?.storage[0]?.kb ?? 0,
    last30d: { total: series.reduce((sum, p) => sum + p.manual + p.scheduled + p.auto, 0), series },
    byType: toRecord(row?.byType),
    byFormat: toRecord(row?.byFormat),
    byOrigin: { manual: byOrigin.manual ?? 0, scheduled: byOrigin.scheduled ?? 0, auto: byOrigin.auto ?? 0 },
    topEventsByStorage: (row?.topEvents ?? []).map((e) => ({
      eventId: String(e._id),
      eventName: e.eventName ?? "Evento removido",
      sizeKb: e.sizeKb,
      count: e.count,
    })),
    activeShares,
    activeSchedules,
    trash: { count: trash.count, sizeKb: trash.kb },
  };
};

const getFilterOptions = async (): Promise<AdminReportFilterOptionsResponseDto> => {
  const { events, creators } = await findReportFilterFacets();
  const users = await findUsersByIdsLean(creators.map((c) => String(c._id)));
  const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name, "pt");

  return {
    events: events.map((e) => ({ id: String(e._id), name: e.name ?? "Evento sem nome" })).sort(byName),
    creators: creators
      .map((c) => ({ id: String(c._id), name: users.get(String(c._id))?.name ?? "Usuário removido" }))
      .sort(byName),
  };
};

/** Move 1 relatório para a lixeira — mesma regra (e permissões) do `DELETE /reports/:id`. */
const trashReport = (id: string, actorUid: string) => deleteReportService(id, actorUid);

/** Em lote só vão `persisted`/`failed`; o resto (em andamento, efêmero, inexistente, já na lixeira) volta em `notFoundIds`. */
const trashManyReports = async (
  ids: string[],
  actorUid: string,
): Promise<{ movedCount: number; notFoundIds: string[] }> => {
  const eligible = await findTrashableReportIds(ids);
  if (eligible.length > 0) {
    const actorId = await resolveUserObjectId(actorUid);
    await trashReportsByIds(eligible, actorId ? String(actorId) : null);
  }
  const eligibleSet = new Set(eligible);
  return { movedCount: eligible.length, notFoundIds: ids.filter((id) => !eligibleSet.has(id)) };
};

/** Revoga todos os links ativos dos relatórios; `revokedCount` conta LINKS revogados. */
const revokeSharesMany = async (
  ids: string[],
  actorUid: string,
): Promise<{ revokedCount: number; notFoundIds: string[] }> => {
  const found = await findActiveReportIds(ids);
  let revokedCount = 0;
  if (found.length > 0) {
    const actorId = await resolveUserObjectId(actorUid);
    const result = await revokeActiveSharesByReportIds(found, actorId ? String(actorId) : null);
    revokedCount = result.modifiedCount;
  }
  const foundSet = new Set(found);
  return { revokedCount, notFoundIds: ids.filter((id) => !foundSet.has(id)) };
};

/** Tentar de novo um relatório `failed`: reabre o mesmo documento e reenfileira (o sweep de recuperação cobre falha do enqueue). */
const retryReport = async (id: string): Promise<AdminReportItemResponseDto> => {
  const reopened = await reopenFailedReport(id);
  if (!reopened) throw new NotFoundError("Relatório com falha não encontrado.");

  emitReportUpdate(reopened);
  await enqueueGenerateReportJob(String(reopened._id), reopened.persistRequested ?? false);

  const [item] = await mapToAdminReportItems([reopened.toObject()]);
  return item;
};

export const adminReportManagementService = {
  listReports,
  getStats,
  getFilterOptions,
  trashReport,
  trashManyReports,
  revokeSharesMany,
  retryReport,
};
