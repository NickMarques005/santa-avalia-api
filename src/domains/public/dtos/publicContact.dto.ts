import { z } from "zod";

/** Ajuda → Contato. Mesmas regras do formulário do front; tetos contra abuso (vira e-mail para o suporte). */
export const PublicContactDto = z.object({
  name: z.string().trim().min(2).max(120),
  email: z.string().trim().email().max(254),
  category: z.string().trim().min(1).max(80),
  subject: z.string().trim().min(5).max(150).regex(/^[^\r\n]*$/),
  message: z.string().trim().min(20).max(5000),
});

export type PublicContactInput = z.infer<typeof PublicContactDto>;
