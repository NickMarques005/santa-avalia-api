import { z } from "zod";
import { APP_ROLE_KEYS } from "@app-types/user/role.types";
import { REQUEST_SORT_VALUES } from "../../types/request.local.types";

export const ListRequestsQuerySchema = z.object({
  type: z
    .enum([
      "account_validation",
      "account_reactivation",
      "role_change",
      "event_access",
      "project_evaluation",
    ])
    .optional(),
  statusFilter: z.enum(["pending", "answered", "expired"]).optional(),
  priority: z.enum(["low", "medium", "high", "urgent"]).optional(),
  sort: z.enum(REQUEST_SORT_VALUES).optional(),
  search: z.string().trim().optional(),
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
  message: z
    .string()
    .min(10, "Mensagem deve ter no mínimo 10 caracteres")
    .optional(),
});

export const CreateEventAccessRequestSchema = z.object({
  eventId: z.string().min(1, "ID do evento é obrigatório"),
  message: z.string().min(10, "Mensagem deve ter no mínimo 10 caracteres"),
});

export const CreateProjectEvaluationRequestSchema = z.object({
  projectId: z.string().min(1, "ID do projeto é obrigatório"),
  formId: z.string().min(1, "ID do formulário é obrigatório"),
  message: z.string().min(10, "Mensagem deve ter no mínimo 10 caracteres"),
});

export const BatchIdsSchema = z.object({
  ids: z
    .array(z.string().min(1))
    .min(1, "Informe ao menos um id"),
});

export type ListRequestsQueryDto = z.infer<typeof ListRequestsQuerySchema>;
export type RejectRequestDto = z.infer<typeof RejectRequestSchema>;
export type BatchIdsDto = z.infer<typeof BatchIdsSchema>;
export type CreateRoleChangeRequestDto = z.infer<
  typeof CreateRoleChangeRequestSchema
>;
export type RequestAccountValidationDto = z.infer<
  typeof RequestAccountValidationSchema
>;
export type CreateEventAccessRequestDto = z.infer<
  typeof CreateEventAccessRequestSchema
>;
export type CreateProjectEvaluationRequestDto = z.infer<
  typeof CreateProjectEvaluationRequestSchema
>;
