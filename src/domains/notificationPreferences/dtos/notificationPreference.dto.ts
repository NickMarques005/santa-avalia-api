import { z } from "zod";

const channelPreferencesPatch = z
  .object({
    inApp: z.boolean(),
    push: z.boolean(),
    email: z.boolean(),
  })
  .partial()
  .strict();

export const UpdateNotificationPreferencesDto = z
  .object({
    pushEnabled: z.boolean(),
    categories: z
      .object({
        event: channelPreferencesPatch,
        invitation: channelPreferencesPatch,
        evaluation: channelPreferencesPatch,
        results: channelPreferencesPatch,
        task: channelPreferencesPatch,
        account: channelPreferencesPatch,
      })
      .partial()
      .strict(),
  })
  .partial()
  .strict()
  .refine((data) => Object.keys(data).length > 0, {
    message: "Informe ao menos um campo para atualizar.",
  });

export type UpdateNotificationPreferencesInput = z.infer<typeof UpdateNotificationPreferencesDto>;
