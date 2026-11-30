import { z } from "zod";
import { AcademicResponsibleDto } from "./academicResponsible.dto";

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
  academicResponsibles: z.array(AcademicResponsibleDto).max(30).optional(),
});

export const UpdateDisciplineDto = z
  .object({
    name: z.string().min(1).max(100).optional(),
    description: z.string().max(500).optional(),
    image: DisciplineImageDto,
    academicResponsibles: z.array(AcademicResponsibleDto).max(30).optional(),
  })
  .refine((data) => Object.keys(data).some((k) => data[k as keyof typeof data] !== undefined), {
    message: "Nenhum campo para atualizar.",
  });

export const ApplyDisciplineTemplateDto = z.object({
  templateId: z.string().min(1, "templateId obrigatório"),
});

export const CreateManyDisciplinesDto = z
  .object({
    items: z.array(CreateDisciplineDto).min(1, "Informe ao menos uma disciplina").max(200),
  })
  .refine(
    (data) => {
      const names = data.items.map((i) => i.name.trim().toLowerCase());
      return new Set(names).size === names.length;
    },
    { message: "Há nomes de disciplina repetidos no lote.", path: ["items"] },
  );

export const DeleteManyDisciplinesDto = z.object({
  ids: z.array(z.string().min(1)).min(1, "Informe ao menos um id").max(50),
});

// projectIds omitido/vazio = desvincula de todos os projetos hoje vinculados
// a esta disciplina (o backend resolve a lista, evita o cliente mandar uma
// seleção que pode estar desatualizada).
export const UnlinkDisciplineProjectsDto = z.object({
  projectIds: z.array(z.string().min(1)).max(200).optional(),
});

export type CreateDisciplineInput = z.infer<typeof CreateDisciplineDto>;
export type UpdateDisciplineInput = z.infer<typeof UpdateDisciplineDto>;
export type ApplyDisciplineTemplateInput = z.infer<typeof ApplyDisciplineTemplateDto>;
export type CreateManyDisciplinesInput = z.infer<typeof CreateManyDisciplinesDto>;
export type DeleteManyDisciplinesInput = z.infer<typeof DeleteManyDisciplinesDto>;
export type UnlinkDisciplineProjectsInput = z.infer<typeof UnlinkDisciplineProjectsDto>;
