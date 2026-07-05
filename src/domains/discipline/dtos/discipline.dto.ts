import { z } from "zod";

const DisciplineImageDto = z
  .object({
    url: z.string().url("URL de imagem inválida"),
    imageId: z.string().nullable().default(null),
  })
  .optional()
  .nullable();

export const CreateDisciplineDto = z.object({
  name: z.string().min(1, "Nome obrigatório").max(100),
  description: z.string().max(500).optional(),
  templateId: z.string().optional(),
  image: DisciplineImageDto,
});

export const UpdateDisciplineDto = z
  .object({
    name: z.string().min(1).max(100).optional(),
    description: z.string().max(500).optional(),
    image: DisciplineImageDto,
  })
  .refine((data) => Object.keys(data).some((k) => data[k as keyof typeof data] !== undefined), {
    message: "Nenhum campo para atualizar.",
  });

export type CreateDisciplineInput = z.infer<typeof CreateDisciplineDto>;
export type UpdateDisciplineInput = z.infer<typeof UpdateDisciplineDto>;
