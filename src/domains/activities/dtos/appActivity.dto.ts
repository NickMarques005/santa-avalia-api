import { z } from "zod";

export const CreateAppActivityAnnouncementDto = z.object({
  kind: z.enum(["system-maintenance", "system-update", "system-announcement", "system-alert"]),
  message: z.string().min(1, "Mensagem obrigatória").max(500),
  label: z.string().max(200).optional(),
});

export type CreateAppActivityAnnouncementInput = z.infer<typeof CreateAppActivityAnnouncementDto>;
