import { z } from "zod";

export const ListBinQuerySchema = z.object({
  search: z.string().optional(),
  page: z.coerce.number().int().positive().default(1),
  limit: z.coerce.number().int().positive().default(10),
});

export const BulkRestoreUsersSchema = z.object({
  ids: z
    .array(z.string().min(1))
    .min(1, "Informe ao menos um ID para restaurar."),
});

export const BulkDeleteUsersSchema = z.object({
  ids: z
    .array(z.string().min(1))
    .min(1, "Informe ao menos um ID para excluir permanentemente."),
});

export type ListBinQueryDto = z.infer<typeof ListBinQuerySchema>;
export type BulkRestoreUsersDto = z.infer<typeof BulkRestoreUsersSchema>;
export type BulkDeleteUsersDto = z.infer<typeof BulkDeleteUsersSchema>;
