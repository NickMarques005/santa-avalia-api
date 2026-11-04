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
  eventId: z.string().regex(/^[0-9a-f]{24}$/i, "ID de evento inválido").optional(),
});

/** `unread-count` e `read-all`: sem `eventId` valem para a lista global; com ele, para o painel daquele evento. */
export const EventScopeQueryDTO = z.object({
  eventId: z.string().regex(/^[0-9a-f]{24}$/i, "ID de evento inválido").optional(),
});

export type ListNotificationsQueryInput = z.infer<typeof ListNotificationsQueryDTO>;

export const ReadBatchDTO = z.object({
  ids: z
    .array(z.string().regex(/^[a-f\d]{24}$/i, "ID de notificação inválido"))
    .min(1, "Informe ao menos um ID.")
    .max(50, "Máximo de 50 notificações por lote."),
});

export type ReadBatchInput = z.infer<typeof ReadBatchDTO>;

export const EventProgressSeenDTO = z.object({
  eventId: z.string().regex(/^[0-9a-f]{24}$/i, "ID de evento inválido"),
  progressKeys: z.array(z.string().max(40)).min(1).max(30),
});
