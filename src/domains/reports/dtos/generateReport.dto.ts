import { ReportColorSchema, ReportLogoImageIdSchema } from "./reportAppearanceFields";
import { z } from "zod";
import { Types } from "mongoose";
import { REPORT_TABLE_THEME_IDS } from "../constants/reportTableThemes.constants";
import { REPORT_CONTEXTS, REPORT_TYPES, REPORT_FORMATS, REPORT_GROUP_BY_TYPES, ReportContext } from "@app-types/models/report.model.types";
import { getReportTypeDefinition } from "../constants/reportCatalog.constants";

const objectIdField = z.string().refine((v) => Types.ObjectId.isValid(v), {
    message: "ID inválido",
});

export const ReportFiltersDto = z.object({
    eventId: objectIdField.optional(),
    presentationId: objectIdField.optional(),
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
 *  - tipo que o contexto não oferece (ex.: comparativo de apresentação);
 *  - `dateRange`: recortar avaliações por data quebraria a identidade com o ranking oficial;
 *  - `disciplineId` / `groupBy`: só fazem sentido onde há ranking de vários projetos (catálogo: `hasRanking`).
 */
export const refineReportScope = (
    data: { context?: ReportContext; type: (typeof REPORT_TYPES)[number]; filters: { dateRange?: unknown; disciplineId?: unknown }; groupBy?: string | null },
    ctx: z.RefinementCtx,
): void => {
    const definition = getReportTypeDefinition(data.context ?? "event", data.type);
    if (!definition) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["type"], message: `O tipo "${data.type}" não existe neste contexto.` });
        return;
    }
    if (data.filters.dateRange) {
        ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ["filters", "dateRange"],
            message: "Filtro por período não é suportado: o relatório usa o resultado consolidado inteiro.",
        });
    }
    if (!definition.hasRanking && data.filters.disciplineId) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["filters", "disciplineId"], message: `Filtro por disciplina não se aplica ao tipo "${data.type}".` });
    }
    if (!definition.hasRanking && data.groupBy) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["groupBy"], message: `Agrupamento não se aplica ao tipo "${data.type}".` });
    }
};

export const GenerateReportDto = z
    .object({
        /** Ausente = evento. */
        context: z.enum(REPORT_CONTEXTS).optional(),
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
        // Filtro mínimo do tipo (RDN Relatórios §2): o projeto, a avaliação ou a origem inteira.
        const requiredKey = getReportTypeDefinition(data.context ?? "event", data.type)?.requiredFilter;
        if (requiredKey && !data.filters[requiredKey]) {
            ctx.addIssue({
                code: z.ZodIssueCode.custom,
                path: ["filters", requiredKey],
                message: `filters.${requiredKey} é obrigatório para o tipo "${data.type}".`,
            });
        }
    });

export type GenerateReportInput = z.infer<typeof GenerateReportDto>;
