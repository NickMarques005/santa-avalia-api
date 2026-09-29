import { z } from "zod";
import { NotificationType } from "@app-types/features/notification/notification.types";

export const VALID_NOTIFICATION_TYPES: NotificationType[] = [
  "form",
  "event",
  "solicitation",
  "update",
  "account",
  "event_invitation",
  "event_entry_request",
];

export const ListNotificationsQueryDTO = z.object({
  page: z.coerce.number().int().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(50).optional(),
  types: z.string().optional(),
  isRead: z.enum(["true", "false"]).optional(),
});

export type ListNotificationsQueryInput = z.infer<typeof ListNotificationsQueryDTO>;

export const ReadBatchDTO = z.object({
  ids: z
    .array(z.string().regex(/^[a-f\d]{24}$/i, "ID de notificação inválido"))
    .min(1, "Informe ao menos um ID.")
    .max(50, "Máximo de 50 notificações por lote."),
});

export type ReadBatchInput = z.infer<typeof ReadBatchDTO>;
