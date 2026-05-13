import { z } from "zod";

export const RequestResetSchema = z.object({
  email: z.string().email("E-mail inválido"),
});

export const ChangePasswordSchema = z.object({
  token: z.string().min(1, "Token é obrigatório"),
  newPassword: z.string().min(8, "Nova senha deve ter no mínimo 8 caracteres"),
});

export const ValidateTokenQuerySchema = z.object({
  token: z.string().min(1, "Token é obrigatório"),
});

export type RequestResetDto = z.infer<typeof RequestResetSchema>;
export type ChangePasswordDto = z.infer<typeof ChangePasswordSchema>;
export type ValidateTokenQueryDto = z.infer<typeof ValidateTokenQuerySchema>;
