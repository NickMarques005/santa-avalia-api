import { z } from "zod";
import { APP_ROLE_KEYS } from "@app-types/user/role.types";

export const CheckAccountSchema = z.object({
  credentials: z.object({
    email: z.email("E-mail inválido"),
    role: z.enum(APP_ROLE_KEYS, { message: "Papel inválido" }),
  }),
});

export const CreateSessionSchema = z.object({
  idToken: z.string().min(1, "Token de autenticação é obrigatório"),
  sessionOnly: z.boolean({
    error: "Parâmetro de sessão é obrigatório",
  }),
});

export type CheckAccountDto = z.infer<typeof CheckAccountSchema>;
export type CreateSessionDto = z.infer<typeof CreateSessionSchema>;
