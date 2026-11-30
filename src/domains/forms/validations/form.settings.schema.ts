import { z } from "zod";

/**
 * Shape de validação de `FormSettings` — tudo opcional em todos os níveis.
 * O painel de criação/edição só expõe algumas configs por vez (o resto fica
 * pra editar depois, no Form Builder), então o contrato de entrada é sempre
 * parcial; o objeto completo é montado por `normalizeFormSettings` (merge
 * com defaults/settings atual).
 */
export const FormExperienceSettingsSchema = z
  .object({
    showQuestionNumbers: z.boolean().optional(),
    oneQuestionPerPage: z.boolean().optional(),
    showSectionProgress: z.boolean().optional(),
    autoSaveDraft: z.boolean().optional(),
    confirmBeforeSubmit: z.boolean().optional(),
    shuffleQuestions: z.boolean().optional(),
  })
  .optional();

export const FormEvaluationSettingsSchema = z
  .object({
    scoringMode: z.enum(["none", "enabled"]).optional(),
    // `null` = sem valor (documentos gravados antes do $unset na padronização de notas da apresentação).
    maxScore: z.number().nullish(),
    setAverageScore: z.boolean().optional(),
    averageScore: z.number().nullish(),
    requireJustificationBelowAverage: z.boolean().optional(),
    showWeightsToEvaluator: z.boolean().optional(),
    allowGeneralComment: z.boolean().optional(),
    requireManualFinalGrade: z.boolean().optional(),
  })
  .optional();

export const FormSettingsSchema = z.object({
  visibility: z.enum(["public", "private", "unlisted"]).optional(),
  experience: FormExperienceSettingsSchema,
  evaluation: FormEvaluationSettingsSchema,
});

export type FormSettingsValidation = z.infer<typeof FormSettingsSchema>;
