import { z } from "zod";
import { Types } from "mongoose";
import { SCHEDULE_FREQUENCIES } from "@app-types/models/reportSchedule.model.types";
import { ReportFiltersDto, ReportAppearanceDto, refineReportScope } from "./generateReport.dto";
import { REPORT_TYPES, REPORT_FORMATS, REPORT_GROUP_BY_TYPES } from "@app-types/models/report.model.types";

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

/**
 * `frequency` bate com os campos presentes (spec técnica §8): "weekly" exige
 * weekday+hour, "once" exige scheduledAt, "on_event_complete" exige eventId
 * e ignora scheduledAt/weekday/hour, "daily" exige hour.
 */
export const CreateReportScheduleDto = z
    .object({
        reportConfig: ReportScheduleConfigDto,
        frequency: z.enum(SCHEDULE_FREQUENCIES),
        scheduledAt: z.string().optional(),
        weekday: z.number().int().min(0).max(6).optional(),
        hour: z.number().int().min(0).max(23).optional(),
        eventId: objectIdField.optional(),
        enabled: z.boolean().optional().default(true),
    })
    .superRefine((data, ctx) => {
        if (data.frequency === "once" && !data.scheduledAt) {
            ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["scheduledAt"], message: "scheduledAt é obrigatório para frequency 'once'." });
        }
        if (data.frequency === "weekly" && (data.weekday === undefined || data.hour === undefined)) {
            ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["weekday"], message: "weekday e hour são obrigatórios para frequency 'weekly'." });
        }
        if (data.frequency === "daily" && data.hour === undefined) {
            ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["hour"], message: "hour é obrigatório para frequency 'daily'." });
        }
        if (data.frequency === "on_event_complete" && !data.eventId) {
            ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["eventId"], message: "eventId é obrigatório para frequency 'on_event_complete'." });
        }
    });

export const UpdateReportScheduleDto = z.object({
    enabled: z.boolean().optional(),
    scheduledAt: z.string().optional(),
    weekday: z.number().int().min(0).max(6).optional(),
    hour: z.number().int().min(0).max(23).optional(),
});

export type CreateReportScheduleInput = z.infer<typeof CreateReportScheduleDto>;
export type UpdateReportScheduleInput = z.infer<typeof UpdateReportScheduleDto>;
