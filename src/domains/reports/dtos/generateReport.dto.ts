import { z } from "zod";
import { Types } from "mongoose";
import { REPORT_TYPES, REPORT_FORMATS, REPORT_GROUP_BY_TYPES } from "@app-types/models/report.model.types";

const objectIdField = z.string().refine((v) => Types.ObjectId.isValid(v), {
    message: "ID inválido",
});

export const ReportFiltersDto = z.object({
    eventId: objectIdField.optional(),
    projectId: objectIdField.optional(),
    evaluationId: objectIdField.optional(),
    disciplineId: objectIdField.optional(),
    dateRange: z
        .object({
            start: z.string(),
            end: z.string(),
        })
        .optional(),
});

export const ReportAppearanceDto = z.object({
    primaryColor: z.string().optional(),
    logoUrl: z.string().optional(),
});

/** Filtro mínimo obrigatório por tipo (RDN Relatórios §2). */
const REQUIRED_FILTER_BY_TYPE: Record<string, "eventId" | "projectId" | "evaluationId"> = {
    evaluation: "evaluationId",
    project: "projectId",
    event: "eventId",
    comparative: "eventId",
};

export const GenerateReportDto = z
    .object({
        type: z.enum(REPORT_TYPES),
        format: z.enum(REPORT_FORMATS),
        title: z.string().min(1).optional(),
        filters: ReportFiltersDto,
        blocks: z.array(z.string()).optional(),
        blockParams: z.record(z.string(), z.number().int()).optional(),
        groupBy: z.enum(REPORT_GROUP_BY_TYPES).nullable().optional(),
        appearance: ReportAppearanceDto.optional(),
        persist: z.boolean(),
    })
    .superRefine((data, ctx) => {
        const requiredKey = REQUIRED_FILTER_BY_TYPE[data.type];
        if (requiredKey && !data.filters[requiredKey]) {
            ctx.addIssue({
                code: z.ZodIssueCode.custom,
                path: ["filters", requiredKey],
                message: `filters.${requiredKey} é obrigatório para o tipo "${data.type}".`,
            });
        }
    });

export type GenerateReportInput = z.infer<typeof GenerateReportDto>;
