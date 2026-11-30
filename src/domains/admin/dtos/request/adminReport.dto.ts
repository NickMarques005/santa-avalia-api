import { z } from "zod";
import { REPORT_CONTEXTS, REPORT_FORMATS, REPORT_STATUSES, REPORT_TYPES } from "@domains/reports/models/report.model.types";
import { REPORT_LIST_ORIGINS, REPORT_LIST_SORTS } from "@domains/reports/constants/reportList.constants";
import { ADMIN_REPORT_MAX_BULK_IDS } from "../../constants/adminReport.constants";

export const ADMIN_REPORT_LIFECYCLES = ["all", "saved", "in_progress", "failed", "ephemeral"] as const;
export type AdminReportLifecycle = (typeof ADMIN_REPORT_LIFECYCLES)[number];

const dateOnly = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use o formato AAAA-MM-DD.");
const booleanQuery = z.enum(["true", "false"]).transform((value) => value === "true");

export const ListAdminReportsQuerySchema = z.object({
  search: z.string().trim().optional(),
  lifecycle: z.enum(ADMIN_REPORT_LIFECYCLES).default("all"),
  type: z.enum(REPORT_TYPES).optional(),
  format: z.enum(REPORT_FORMATS).optional(),
  // Status explícito vence o `lifecycle` (ex.: "Pronto" mesmo no filtro "Todos", que esconde os efêmeros).
  status: z.enum(REPORT_STATUSES).optional(),
  origin: z.enum(REPORT_LIST_ORIGINS).optional(),
  /** Evento ou apresentação. */
  context: z.enum(REPORT_CONTEXTS).optional(),
  eventId: z.string().min(1).optional(),
  presentationId: z.string().min(1).optional(),
  createdBy: z.string().min(1).optional(),
  from: dateOnly.optional(),
  to: dateOnly.optional(),
  sharedOnly: booleanQuery.optional(),
  sort: z.enum(REPORT_LIST_SORTS).default("date_desc"),
  page: z.coerce.number().int().positive().default(1),
  limit: z.coerce.number().int().positive().default(12),
});

export type ListAdminReportsQueryDto = z.infer<typeof ListAdminReportsQuerySchema>;

export const ListBinReportsQuerySchema = z.object({
  search: z.string().trim().optional(),
  type: z.enum(REPORT_TYPES).optional(),
  format: z.enum(REPORT_FORMATS).optional(),
  deletedBy: z.string().min(1).optional(),
  page: z.coerce.number().int().positive().default(1),
  limit: z.coerce.number().int().positive().default(12),
});

export type ListBinReportsQueryDto = z.infer<typeof ListBinReportsQuerySchema>;

export const BulkReportIdsSchema = z.object({
  ids: z
    .array(z.string().min(1))
    .min(1, "Informe ao menos um ID de relatório.")
    .max(ADMIN_REPORT_MAX_BULK_IDS, `Máximo de ${ADMIN_REPORT_MAX_BULK_IDS} relatórios por operação.`),
});

export type BulkReportIdsDto = z.infer<typeof BulkReportIdsSchema>;
