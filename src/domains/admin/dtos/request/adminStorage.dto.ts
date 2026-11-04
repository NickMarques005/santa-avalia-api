import { z } from "zod";
import { FILE_KINDS, FILE_LIST_SORTS, MAX_DELETE_KEYS, MAX_LIST_LIMIT } from "../../constants/adminStorage.constants";

const booleanQuery = z.enum(["true", "false"]).transform((value) => value === "true");

export const StorageRefreshQuerySchema = z.object({ refresh: booleanQuery.optional() });

export const StorageBrowseQuerySchema = z.object({
  prefix: z.string().max(300).optional(),
  page: z.coerce.number().int().min(1).optional(),
  limit: z.coerce.number().int().positive().max(MAX_LIST_LIMIT).optional(),
  q: z.string().max(100).optional(),
  sort: z.enum(FILE_LIST_SORTS).optional(),
  kind: z.enum(FILE_KINDS).optional(),
  status: z.enum(["in_use", "unused"]).optional(),
});

export const StorageFilesQuerySchema = z.object({
  page: z.coerce.number().int().min(1).optional(),
  limit: z.coerce.number().int().positive().max(MAX_LIST_LIMIT).optional(),
  sort: z.enum(FILE_LIST_SORTS).optional(),
  kind: z.enum(FILE_KINDS).optional(),
  status: z.enum(["in_use", "unused"]).optional(),
  group: z.string().max(60).optional(),
});

export const StorageKeyQuerySchema = z.object({ key: z.string().min(1).max(500) });

export const DeleteStorageFilesSchema = z.object({
  keys: z.array(z.string().min(1).max(500)).min(1).max(MAX_DELETE_KEYS),
  // Apaga mesmo arquivos que o banco ainda cita (usado só quando o admin confirma o risco).
  force: z.boolean().optional(),
});
