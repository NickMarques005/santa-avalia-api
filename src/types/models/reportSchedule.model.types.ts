import { Types } from "mongoose";
import { AuditableDocument } from "./audit.types";
import { IReportFilters, IReportAppearance, ReportType, ReportFormatType, GroupByType } from "./report.model.types";

// RDN Relatórios §9.
export const SCHEDULE_FREQUENCIES = ["once", "daily", "weekly", "on_event_complete"] as const;
export type ScheduleFrequency = (typeof SCHEDULE_FREQUENCIES)[number];

/** Espelha ReportGenerateRequest sem `persist` — schedule sempre persiste (RDN §9). */
export interface IReportScheduleConfig {
    type: ReportType;
    format: ReportFormatType;
    title?: string;
    filters: IReportFilters;
    blocks?: string[];
    blockParams?: Record<string, number>;
    groupBy?: GroupByType;
    appearance?: IReportAppearance;
}

export interface IReportSchedule {
    reportConfig: IReportScheduleConfig;
    frequency: ScheduleFrequency;
    /** ISO datetime — "once" (data/hora exata). */
    scheduledAt?: Date | null;
    /** 0-6 — "weekly". */
    weekday?: number | null;
    /** UTC — "weekly"/"daily". */
    hour?: number | null;
    /** Obrigatório em "on_event_complete" — dispara na transição in_progress -> completed. */
    eventId?: Types.ObjectId | null;
    enabled: boolean;
    lastRunAt?: Date | null;
    nextRunAt?: Date | null;
    createdAt?: Date;
    updatedAt?: Date;
}

export type ReportScheduleDocument = AuditableDocument<IReportSchedule>;
