import { z } from "zod";
import { APP_ROLE_KEYS } from "@app-types/user/role.types";

export const ListRequestsQuerySchema = z.object({
  type: z.enum(["role_change_request", "account_validation", "team_join_request", "permission_request"]).optional(),
  status: z.enum(["pending", "approved", "rejected", "expired"]).optional(),
  priority: z.enum(["low", "medium", "high", "urgent"]).optional(),
  page: z.coerce.number().int().positive().default(1),
  limit: z.coerce.number().int().positive().default(10),
});

export const RejectRequestSchema = z.object({
  rejectionReason: z.string().min(1, "Motivo da rejeição é obrigatório"),
});

export const CreateRoleChangeRequestSchema = z.object({
  requestedRole: z.enum(APP_ROLE_KEYS, { message: "Cargo inválido" }),
  message: z.string().min(10, "Mensagem deve ter no mínimo 10 caracteres"),
});

export const RequestAccountValidationSchema = z.object({
  message: z.string().min(10, "Mensagem deve ter no mínimo 10 caracteres").optional(),
});

export type ListRequestsQueryDto = z.infer<typeof ListRequestsQuerySchema>;
export type RejectRequestDto = z.infer<typeof RejectRequestSchema>;
export type CreateRoleChangeRequestDto = z.infer<typeof CreateRoleChangeRequestSchema>;
export type RequestAccountValidationDto = z.infer<typeof RequestAccountValidationSchema>;
