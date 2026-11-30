import { z } from "zod";
import { FormSettingsDto, FormThemeDto } from "@domains/forms/dtos/form.dto";

export { BulkTemplateIdsDto } from "@domains/templates/shared/bulkTemplateIds.dto";
export type { BulkTemplateIdsInput } from "@domains/templates/shared/bulkTemplateIds.dto";

export const CreateFormTemplateDto = z.object({
  title: z.string().min(1, "Título obrigatório").max(200),
  description: z.string().max(2000).optional(),
  tags: z.array(z.string().max(50)).max(20).optional(),
  theme: FormThemeDto.optional(),
  settings: FormSettingsDto.optional(),
});

export const UpdateFormTemplateDto = z
  .object({
    title: z.string().min(1).max(200).optional(),
    description: z.string().max(2000).optional(),
    tags: z.array(z.string().max(50)).max(20).optional(),
    isEditableByOthers: z.boolean().optional(),
    theme: FormThemeDto.optional(),
    settings: FormSettingsDto.optional(),
  })
  .refine((data) => Object.keys(data).some((k) => data[k as keyof typeof data] !== undefined), {
    message: "Nenhum campo para atualizar.",
  });

export const UseFormTemplateDto = z.object({
  title: z.string().min(1).max(200).optional(),
});

export const ApplyFormTemplateDto = z.object({
  templateId: z.string().min(1, "templateId obrigatório"),
});

export type CreateFormTemplateInput = z.infer<typeof CreateFormTemplateDto>;
export type UpdateFormTemplateInput = z.infer<typeof UpdateFormTemplateDto>;
export type UseFormTemplateInput = z.infer<typeof UseFormTemplateDto>;
export type ApplyFormTemplateInput = z.infer<typeof ApplyFormTemplateDto>;
