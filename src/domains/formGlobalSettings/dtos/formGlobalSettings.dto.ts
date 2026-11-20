import { z } from "zod";

const themeColorEnum = z.enum([
  "blue", "purple", "wine", "red", "orange", "white", "green", "teal", "indigo", "yellow",
]);

export const UpdateFormGlobalSettingsDto = z
  .object({
    autoVersioningEnabled: z.boolean(),
    defaultQuestionsRequired: z.boolean(),
    confirmBeforeDeleteQuestion: z.boolean(),
    // Nullable — clicar na cor já selecionada desmarca (sem tema padrão definido, frontend usa azul).
    defaultThemeColor: themeColorEnum.nullable(),
    defaultShowQuestionNumbers: z.boolean(),
    defaultOneQuestionPerPage: z.boolean(),
    defaultScoringMode: z.enum(["none", "enabled"]),
    defaultMaxScore: z.number().min(1).max(1000),
    defaultSubmissionMode: z.enum(["single", "singleWithRevision", "multiple"]),
    defaultConfirmationMessage: z.string().max(500),
    defaultNotifyOnSubmission: z.boolean(),
    formSessionOnExit: z.enum(["ask", "keep", "close"]),
  })
  .partial()
  .refine((data) => Object.keys(data).length > 0, {
    message: "Informe ao menos um campo para atualizar.",
  });

export type UpdateFormGlobalSettingsInput = z.infer<typeof UpdateFormGlobalSettingsDto>;
