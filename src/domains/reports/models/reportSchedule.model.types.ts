import { Types } from "mongoose";
import { AuditableDocument } from "../../../types/mongoose/auditableDocument.types";
import { IReportFilters, IReportAppearance, ReportType, ReportFormatType, GroupByType } from "./report.model.types";

// Só "ao encerrar o evento": data/hora, diária e semanal saíram em 2026-11-19 (gerar antes do fim dava relatório
// parcial; depois do fim, é só gerar na hora).
export const SCHEDULE_FREQUENCIES = ["on_event_complete"] as const;
export type ScheduleFrequency = (typeof SCHEDULE_FREQUENCIES)[number];

/** Espelha ReportGenerateRequest sem `persist` — schedule sempre persiste. */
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
    /** Dispara na transição in_progress -> completed deste evento. */
    eventId: Types.ObjectId;
    enabled: boolean;
    lastRunAt?: Date | null;
    createdAt?: Date;
    updatedAt?: Date;
}

export type ReportScheduleDocument = AuditableDocument<IReportSchedule>;
