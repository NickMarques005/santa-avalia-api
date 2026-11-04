import { z } from "zod";
import { APP_LOG_CATEGORIES, APP_LOG_LEVELS } from "@domains/logs/models/appLog.model";

const dateOnly = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use o formato AAAA-MM-DD.");

export const ListAdminLogsQuerySchema = z.object({
  level: z.enum(APP_LOG_LEVELS).optional(),
  category: z.enum(APP_LOG_CATEGORIES).optional(),
  search: z.string().trim().max(100).optional(),
  from: dateOnly.optional(),
  to: dateOnly.optional(),
  page: z.coerce.number().int().positive().default(1),
  limit: z.coerce.number().int().positive().max(100).default(30),
});
