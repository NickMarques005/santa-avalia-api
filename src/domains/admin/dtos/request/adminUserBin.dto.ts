import { z } from "zod";

export const ListBinQuerySchema = z.object({
  search: z.string().optional(),
  page: z.coerce.number().int().positive().default(1),
  limit: z.coerce.number().int().positive().default(10),
});

export type ListBinQueryDto = z.infer<typeof ListBinQuerySchema>;
