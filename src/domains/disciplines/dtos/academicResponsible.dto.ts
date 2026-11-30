import { z } from "zod";

/**
 * Reaproveitado por Discipline (evento) e Template_Discipline — mesmo shape,
 * sem FK pra User (texto livre / snapshot).
 */
export const AcademicResponsibleDto = z.object({
  id: z.string().optional().nullable(),
  name: z.string().min(1, "Nome obrigatório").max(150),
  avatarUrl: z.string().url().optional().nullable(),
  avatarImageId: z.string().optional().nullable(),
  username: z.string().optional().nullable(),
});

export type AcademicResponsibleInput = z.infer<typeof AcademicResponsibleDto>;
