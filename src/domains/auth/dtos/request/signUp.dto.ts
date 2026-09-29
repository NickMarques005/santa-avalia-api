import { z } from "zod";
import { APP_ROLE_KEYS } from "@app-types/user/role.types";

export const SignUpSchema = z.object({
  credentials: z.object({
    name: z.string().min(3, "Nome deve ter no mínimo 3 caracteres").max(25, "Nome deve ter no máximo 25 caracteres"),
    username: z.string().min(1, "Username é obrigatório"),
    email: z.string().email("E-mail inválido"),
    password: z.string().min(8, "Senha deve ter no mínimo 8 caracteres"),
    role: z.enum(APP_ROLE_KEYS, { message: "Papel inválido" }),
  }),
});

export const ResendVerificationSchema = z.object({
  email: z.string().email("E-mail inválido"),
});

export const VerifyAccountSchema = z.object({
  token: z.string().min(1, "Token de verificação ausente."),
  password: z.string().min(8, "Senha deve ter no mínimo 8 caracteres").optional(),
});

export type SignUpDto = z.infer<typeof SignUpSchema>;
export type ResendVerificationDto = z.infer<typeof ResendVerificationSchema>;
export type VerifyAccountDto = z.infer<typeof VerifyAccountSchema>;
