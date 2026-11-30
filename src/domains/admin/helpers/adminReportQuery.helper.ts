import type { ReportListOrigin } from "@domains/reports/constants/reportList.constants";
import { NOT_TRASHED, REPORT_CONTEXT_QUERY, REPORT_ORIGIN_QUERY } from "@domains/reports/repositories/report.repository";
import type { ReportContext, ReportFormatType, ReportStatus, ReportType } from "@domains/reports/models/report.model.types";
import type { AdminReportLifecycle } from "../dtos/request/adminReport.dto";
import { ADMIN_REPORT_TZ_OFFSET } from "../constants/adminReport.constants";

/**
 * Status de cada pill do filtro. "Todos" não inclui os efêmeros (`ready`/`expired`): são links de 1h do
 * autoatendimento do avaliador e só atrapalham a gestão — aparecem no pill "Efêmeros".
 */
export const ADMIN_REPORT_LIFECYCLE_STATUSES: Record<AdminReportLifecycle, ReportStatus[]> = {
  all: ["persisted", "requested", "generating", "failed"],
  saved: ["persisted"],
  in_progress: ["requested", "generating"],
  failed: ["failed"],
  ephemeral: ["ready", "expired"],
};

const escapeRegex = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const DAY_MS = 24 * 60 * 60 * 1000;

/** `AAAA-MM-DD` no fuso do admin → [início do dia, início do dia seguinte). */
export const dayStart = (date: string) => new Date(`${date}T00:00:00${ADMIN_REPORT_TZ_OFFSET}`);
export const dayEndExclusive = (date: string) => new Date(dayStart(date).getTime() + DAY_MS);

export interface AdminReportQueryInput {
  search?: string;
  lifecycle: AdminReportLifecycle;
  type?: ReportType;
  format?: ReportFormatType;
  status?: ReportStatus;
  origin?: ReportListOrigin;
  context?: ReportContext;
  eventId?: string;
  presentationId?: string;
  createdBy?: string;
  from?: string;
  to?: string;
  /** Ids com link ativo (resolvidos pelo service) — só entra se o filtro "com link ativo" estiver ligado. */
  sharedReportIds?: string[];
  /** Ids de usuários cujo nome bate com a busca (resolvidos pelo service). */
  searchCreatorIds?: string[];
}

const searchClause = (search: string | undefined, creatorIds: string[] | undefined) => {
  const term = search?.trim();
  if (!term) return null;
  const regex = { $regex: escapeRegex(term), $options: "i" };
  return {
    $or: [
      { title: regex },
      { eventName: regex },
      { presentationName: regex },
      { subjectName: regex },
      ...(creatorIds?.length ? [{ createdBy: { $in: creatorIds } }] : []),
    ],
  };
};

/** Query da lista de gerenciamento — sempre exclui a lixeira. Pura: quem resolve ids externos é o service. */
export const buildAdminReportQuery = (input: AdminReportQueryInput): Record<string, unknown> => {
  const query: Record<string, unknown> = { ...NOT_TRASHED };

  query.status = input.status ?? { $in: ADMIN_REPORT_LIFECYCLE_STATUSES[input.lifecycle] };
  if (input.type) query.type = input.type;
  if (input.format) query.format = input.format;
  if (input.origin) Object.assign(query, REPORT_ORIGIN_QUERY[input.origin]);
  if (input.context) Object.assign(query, REPORT_CONTEXT_QUERY[input.context]);
  if (input.eventId) query.eventId = input.eventId;
  if (input.presentationId) query.presentationId = input.presentationId;
  if (input.createdBy) query.createdBy = input.createdBy;
  if (input.sharedReportIds) query._id = { $in: input.sharedReportIds };

  if (input.from || input.to) {
    query.createdAt = {
      ...(input.from ? { $gte: dayStart(input.from) } : {}),
      ...(input.to ? { $lt: dayEndExclusive(input.to) } : {}),
    };
  }

  Object.assign(query, searchClause(input.search, input.searchCreatorIds));
  return query;
};

export interface BinReportQueryInput {
  search?: string;
  type?: ReportType;
  format?: ReportFormatType;
  deletedBy?: string;
  searchCreatorIds?: string[];
}

/** Query da lixeira. */
export const buildBinReportQuery = (input: BinReportQueryInput): Record<string, unknown> => {
  const query: Record<string, unknown> = { isDeleted: true };
  if (input.type) query.type = input.type;
  if (input.format) query.format = input.format;
  if (input.deletedBy) query.deletedBy = input.deletedBy;
  Object.assign(query, searchClause(input.search, input.searchCreatorIds));
  return query;
};
