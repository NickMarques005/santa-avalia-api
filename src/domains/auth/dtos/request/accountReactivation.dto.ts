import { z } from "zod";

export const RequestReactivationTokenSchema = z.object({
    identifier: z.string().min(1, "E-mail ou nome de usuário é obrigatório"),
});

export const ConfirmReactivationTokenSchema = z.object({
    token: z.string().min(1, "Token é obrigatório"),
    message: z.string().max(600, "Mensagem deve ter no máximo 600 caracteres").optional(),
});

export type RequestReactivationTokenDto = z.infer<typeof RequestReactivationTokenSchema>;
export type ConfirmReactivationTokenDto = z.infer<typeof ConfirmReactivationTokenSchema>;
