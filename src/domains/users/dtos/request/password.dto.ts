import { z } from "zod";

export const UpdatePasswordSchema = z.object({
  newPassword: z
    .string({ error: "Nova senha não foi especificada." })
    .min(8, "A nova senha deve ter pelo menos 8 caracteres.")
    .max(128, "A nova senha deve ter no máximo 128 caracteres."),
});
