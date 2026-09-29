import { z } from "zod";
import { APP_ROLE_KEYS } from "@app-types/user/role.types";

export const CreateUserSchema = z.object({
  name: z.string().min(1, "Nome é obrigatório"),
  email: z.email("E-mail inválido"),
  role: z.enum(APP_ROLE_KEYS, { message: "Papel inválido" }),
  username: z.string().min(1).optional(),
});

export const UpdateUserSchema = z.object({
  name: z.string().min(1).optional(),
  role: z.enum(APP_ROLE_KEYS).optional(),
  status: z.enum(["awaiting_approval", "active", "inactive"]).optional(),
});

export const ListUsersQuerySchema = z.object({
  search: z.string().optional(),
  page: z.coerce.number().int().positive().default(1),
  limit: z.coerce.number().int().positive().default(10),
  status: z
    .enum(["pending", "awaiting_approval", "active", "inactive", "all"])
    .optional(),
  isEmailVerified: z
    .enum(["true", "false"])
    .optional()
    .transform((val) => (val === undefined ? undefined : val === "true")),
});

export const BulkRemoveUsersSchema = z.object({
  ids: z
    .array(z.string().min(1))
    .min(1, "Informe ao menos um ID para mover para a lixeira."),
});

export type CreateUserRequestDto = z.infer<typeof CreateUserSchema>;
export type UpdateUserRequestDto = z.infer<typeof UpdateUserSchema>;
export type ListUsersQueryDto = z.infer<typeof ListUsersQuerySchema>;
export type BulkRemoveUsersDto = z.infer<typeof BulkRemoveUsersSchema>;
