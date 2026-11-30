import { z } from "zod";
import { Types } from "mongoose";
import { SCHEDULE_FREQUENCIES } from "@domains/reports/models/reportSchedule.model.types";
import { ReportFiltersDto, ReportAppearanceDto, refineReportScope } from "./generateReport.dto";
import { REPORT_TYPES, REPORT_FORMATS, REPORT_GROUP_BY_TYPES } from "@domains/reports/models/report.model.types";

const objectIdField = z.string().refine((v) => Types.ObjectId.isValid(v), {
    message: "ID inválido",
});

const ReportScheduleConfigDto = z.object({
    type: z.enum(REPORT_TYPES),
    format: z.enum(REPORT_FORMATS),
    title: z.string().min(1).optional(),
    filters: ReportFiltersDto,
    blocks: z.array(z.string()).optional(),
    blockParams: z.record(z.string(), z.number().int()).optional(),
    groupBy: z.enum(REPORT_GROUP_BY_TYPES).nullable().optional(),
    appearance: ReportAppearanceDto.optional(),
}).superRefine(refineReportScope);

/** Agendamento = gerar sozinho quando o evento encerrar (único modo). */
export const CreateReportScheduleDto = z.object({
    reportConfig: ReportScheduleConfigDto,
    frequency: z.enum(SCHEDULE_FREQUENCIES),
    eventId: objectIdField,
    enabled: z.boolean().optional().default(true),
});

export const UpdateReportScheduleDto = z.object({
    enabled: z.boolean().optional(),
});

export type CreateReportScheduleInput = z.infer<typeof CreateReportScheduleDto>;
export type UpdateReportScheduleInput = z.infer<typeof UpdateReportScheduleDto>;
