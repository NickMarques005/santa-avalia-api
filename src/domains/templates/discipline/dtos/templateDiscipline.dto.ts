import { z } from "zod";
import { AcademicResponsibleDto } from "@domains/disciplines/dtos/academicResponsible.dto";
export { TemplateVisibilityDto } from "@domains/templates/shared/templateVisibility.dto";
export type { TemplateVisibilityInput } from "@domains/templates/shared/templateVisibility.dto";
export { BulkTemplateIdsDto } from "@domains/templates/shared/bulkTemplateIds.dto";
export type { BulkTemplateIdsInput } from "@domains/templates/shared/bulkTemplateIds.dto";

export const CreateTemplateDisciplineDto = z.object({
  name: z.string().min(1, "Nome obrigatório").max(100),
  description: z.string().max(500).optional(),
  avatarUrl: z.string().url().optional().nullable(),
  academicResponsibles: z.array(AcademicResponsibleDto).max(30).optional(),
  tags: z.array(z.string().max(50)).max(20).optional(),
});

export const UpdateTemplateDisciplineDto = z
  .object({
    name: z.string().min(1).max(100).optional(),
    description: z.string().max(500).optional(),
    avatarUrl: z.string().url().optional().nullable(),
    academicResponsibles: z.array(AcademicResponsibleDto).max(30).optional(),
    tags: z.array(z.string().max(50)).max(20).optional(),
    isEditableByOthers: z.boolean().optional(),
  })
  .refine((data) => Object.keys(data).some((k) => data[k as keyof typeof data] !== undefined), {
    message: "Nenhum campo para atualizar.",
  });

export type CreateTemplateDisciplineInput = z.infer<typeof CreateTemplateDisciplineDto>;
export type UpdateTemplateDisciplineInput = z.infer<typeof UpdateTemplateDisciplineDto>;
