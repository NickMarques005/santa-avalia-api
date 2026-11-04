import type { ReportItem } from "@app-types/features/report/report.types";

export interface AdminReportPaginationMeta {
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

/** Relatório para o painel admin: o item da biblioteca + dono resolvido, links ativos e "travado". */
export interface AdminReportItemResponseDto extends ReportItem {
  createdByAvatar: string | null;
  activeShareCount: number;
  /** `requested`/`generating` sem andamento há mais que o limite — candidato a atenção do admin. */
  isStuck: boolean;
}

export interface BinReportItemResponseDto extends AdminReportItemResponseDto {
  deletedAt: string;
  deletedBy: string | null;
  deletedByName: string | null;
  /** Quando a purga automática apaga o relatório de vez. */
  purgeAt: string;
}

export interface ListAdminReportsResponseDto {
  reports: AdminReportItemResponseDto[];
  meta: AdminReportPaginationMeta;
}

export interface ListBinReportsResponseDto {
  reports: BinReportItemResponseDto[];
  meta: AdminReportPaginationMeta;
}

export interface AdminReportSeriesPoint {
  date: string;
  manual: number;
  scheduled: number;
  auto: number;
}

export interface AdminReportStatsResponseDto {
  /** Visíveis na lista padrão: salvos + em andamento + falhos. */
  total: number;
  persisted: number;
  failed: number;
  inProgress: number;
  stuck: number;
  /** Falhos + travados — o que o banner "precisam de atenção" mostra. */
  attention: number;
  storageKb: number;
  last30d: { total: number; series: AdminReportSeriesPoint[] };
  byType: Record<string, number>;
  byFormat: Record<string, number>;
  byOrigin: { manual: number; scheduled: number; auto: number };
  topEventsByStorage: { eventId: string; eventName: string; sizeKb: number; count: number }[];
  activeShares: number;
  activeSchedules: number;
  trash: { count: number; sizeKb: number };
}

export interface AdminReportFilterOptionsResponseDto {
  events: { id: string; name: string }[];
  creators: { id: string; name: string }[];
}

export interface AdminReportBinStatsResponseDto {
  count: number;
  sizeKb: number;
  expiringSoonCount: number;
}
