import { z } from "zod";
import { EVENT_STATUSES } from "@app-types/features/event/event.structure.types";

export const ListAdminEventsQuerySchema = z.object({
  search: z.string().optional(),
  status: z.enum(EVENT_STATUSES).optional(),
  lifecycle: z.enum(["active", "archived"]).optional(),
  page: z.coerce.number().int().positive().default(1),
  limit: z.coerce.number().int().positive().default(10),
});

export const BulkEventIdsSchema = z.object({
  ids: z
    .array(z.string().min(1))
    .min(1, "Informe ao menos um ID de evento."),
});

export type ListAdminEventsQueryDto = z.infer<typeof ListAdminEventsQuerySchema>;
export type BulkEventIdsDto = z.infer<typeof BulkEventIdsSchema>;
