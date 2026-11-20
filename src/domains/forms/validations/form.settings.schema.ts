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

export const FormSubmissionSettingsSchema = z
  .object({
    mode: z.enum(["single", "singleWithRevision", "multiple"]).optional(),
    allowSubmissionAfterEvent: z.boolean().optional(),
    confirmationMessage: z.string().optional(),
  })
  .optional();

export const FormReportsSettingsSchema = z
  .object({
    includeComments: z.boolean().optional(),
    aggregationMethod: z.enum(["mean", "median", "trimmedMean", "weightedMean"]).optional(),
    showScoreBreakdownByCriteria: z.boolean().optional(),
    generateComparativeCharts: z.boolean().optional(),
  })
  .optional();

export const FormNotificationsSettingsSchema = z
  .object({
    notifyOnSubmission: z.boolean().optional(),
    notifyOnBelowAverage: z.boolean().optional(),
    channel: z.enum(["inApp", "email", "both"]).optional(),
  })
  .optional();

export const FormSettingsSchema = z.object({
  visibility: z.enum(["public", "private", "unlisted"]).optional(),
  experience: FormExperienceSettingsSchema,
  evaluation: FormEvaluationSettingsSchema,
  submission: FormSubmissionSettingsSchema,
  reports: FormReportsSettingsSchema,
  notifications: FormNotificationsSettingsSchema,
});

export type FormSettingsValidation = z.infer<typeof FormSettingsSchema>;
