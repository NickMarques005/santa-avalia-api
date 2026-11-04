import { ReportColorSchema, ReportLogoImageIdSchema } from "./reportAppearanceFields";
import { z } from "zod";
import { Types } from "mongoose";
import { REPORT_TABLE_THEME_IDS } from "../constants/reportTableThemes.constants";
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
    primaryColor: ReportColorSchema.optional(),
    logoImageId: ReportLogoImageIdSchema.nullable().optional(),
    // false = relatório sem logo; ausente herda (evento → padrão).
    showLogo: z.boolean().optional(),
    tableTheme: z.enum(REPORT_TABLE_THEME_IDS).optional(),
});

/**
 * Combinações que o relatório NÃO sabe honrar são recusadas (400) em vez de ignoradas em silêncio (D7.6):
 *  - `dateRange`: recortar avaliações por data quebraria a identidade com o ranking oficial da consolidação;
 *  - `disciplineId` / `groupBy`: só fazem sentido onde há ranking de vários projetos (evento/comparativo).
 */
export const refineReportScope = (
    data: { type: string; filters: { dateRange?: unknown; disciplineId?: unknown }; groupBy?: string | null },
    ctx: z.RefinementCtx,
): void => {
    if (data.filters.dateRange) {
        ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ["filters", "dateRange"],
            message: "Filtro por período não é suportado: o relatório usa o resultado consolidado do evento inteiro.",
        });
    }
    const hasRanking = data.type === "event" || data.type === "comparative";
    if (!hasRanking && data.filters.disciplineId) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["filters", "disciplineId"], message: `Filtro por disciplina não se aplica ao tipo "${data.type}".` });
    }
    if (!hasRanking && data.groupBy) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["groupBy"], message: `Agrupamento não se aplica ao tipo "${data.type}".` });
    }
};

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
        title: z.string().trim().min(1).max(120).optional(),
        filters: ReportFiltersDto,
        blocks: z.array(z.string()).optional(),
        blockParams: z.record(z.string(), z.number().int()).optional(),
        groupBy: z.enum(REPORT_GROUP_BY_TYPES).nullable().optional(),
        appearance: ReportAppearanceDto.optional(),
        persist: z.boolean(),
        /** Template de relatório de onde a configuração veio — só conta o uso (não altera a geração). */
        templateId: objectIdField.optional(),
    })
    .superRefine((data, ctx) => {
        refineReportScope(data, ctx);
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
