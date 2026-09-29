import { z } from "zod";

export { BulkEventIdsSchema } from "./adminEventManagement.dto";
export type { BulkEventIdsDto } from "./adminEventManagement.dto";

export const ListBinEventsQuerySchema = z.object({
  search: z.string().optional(),
  page: z.coerce.number().int().positive().default(1),
  limit: z.coerce.number().int().positive().default(10),
});

export type ListBinEventsQueryDto = z.infer<typeof ListBinEventsQuerySchema>;
