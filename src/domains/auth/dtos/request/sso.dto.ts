import { z } from "zod";
import { APP_ROLE_KEYS } from "@app-types/user/role.types";

const SSOCredentialsSchema = z.object({
  email: z.string().email("E-mail inválido"),
  name: z.string().min(1, "Nome é obrigatório"),
  uid: z.string().min(1, "UID é obrigatório"),
  avatar: z.string().optional(),
});

export const SSOSignUpSchema = z.object({
  credentials: SSOCredentialsSchema,
  idToken: z.string().min(1, "idToken é obrigatório"),
  userRole: z.enum(APP_ROLE_KEYS, { message: "Papel inválido" }),
});

export const SSOSignInSchema = z.object({
  credentials: SSOCredentialsSchema,
  idToken: z.string().min(1, "idToken é obrigatório"),
  userRole: z.enum(APP_ROLE_KEYS, { message: "Papel inválido" }),
});

export type SSOSignUpDto = z.infer<typeof SSOSignUpSchema>;
export type SSOSignInDto = z.infer<typeof SSOSignInSchema>;
