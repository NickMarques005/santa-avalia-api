import { z } from "zod";
import { REPORT_CONTEXTS, REPORT_TYPES, REPORT_FORMATS, REPORT_GROUP_BY_TYPES } from "@domains/reports/models/report.model.types";
import { ReportAppearanceDto } from "@domains/reports/dtos/generateReport.dto";
import { TEMPLATE_SORT_VALUES } from "@domains/templates/shared/mapTemplateSortToDatabase";

export { BulkTemplateIdsDto } from "@domains/templates/shared/bulkTemplateIds.dto";
export type { BulkTemplateIdsInput } from "@domains/templates/shared/bulkTemplateIds.dto";

// Só a FORMA aqui — que as peças pertencem ao catálogo do tipo e que o agrupamento
// cabe nele é validado no service (precisa do `reportType` já mesclado no update).
const reportTemplateConfigShape = {
  /** Ausente = evento. */
  context: z.enum(REPORT_CONTEXTS).optional(),
  reportType: z.enum(REPORT_TYPES),
  format: z.enum(REPORT_FORMATS),
  blocks: z.array(z.string().min(1).max(100)).max(50).optional(),
  blockParams: z.record(z.string(), z.number().int()).optional(),
  groupBy: z.enum(REPORT_GROUP_BY_TYPES).nullable().optional(),
  appearance: ReportAppearanceDto.nullable().optional(),
};

export const CreateReportTemplateDto = z.object({
  title: z.string().trim().min(1, "Título obrigatório").max(120),
  description: z.string().max(2000).optional(),
  tags: z.array(z.string().max(50)).max(20).optional(),
  ...reportTemplateConfigShape,
});

export const UpdateReportTemplateDto = z
  .object({
    title: z.string().trim().min(1).max(120).optional(),
    description: z.string().max(2000).optional(),
    tags: z.array(z.string().max(50)).max(20).optional(),
    isEditableByOthers: z.boolean().optional(),
    ...reportTemplateConfigShape,
    // no update tudo é opcional
    reportType: reportTemplateConfigShape.reportType.optional(),
    format: reportTemplateConfigShape.format.optional(),
  })
  .refine((data) => Object.keys(data).some((k) => data[k as keyof typeof data] !== undefined), {
    message: "Nenhum campo para atualizar.",
  });

/** Query de GET /templates/reports (além de page/limit/search/includeArchived/tags/ownership, tratados no controller). */
export const ListReportTemplatesQueryDto = z.object({
  /** A tela de geração lista só os modelos do contexto da origem. */
  context: z.enum(REPORT_CONTEXTS).optional(),
  reportType: z.enum(REPORT_TYPES).optional(),
  format: z.enum(REPORT_FORMATS).optional(),
  sort: z.enum(TEMPLATE_SORT_VALUES).optional(),
});

export type CreateReportTemplateInput = z.infer<typeof CreateReportTemplateDto>;
export type UpdateReportTemplateInput = z.infer<typeof UpdateReportTemplateDto>;
