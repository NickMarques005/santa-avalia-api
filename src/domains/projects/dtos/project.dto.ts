import { z } from "zod";
import { Types } from "mongoose";

const ProjectImageDto = z
  .object({
    url: z.string().url("URL de imagem inválida"),
    imageId: z.string().nullable().default(null),
  })
  .optional()
  .nullable();

const ProjectGroupMemberDto = z.object({
  name: z.string().min(1, "Nome do membro obrigatório"),
  email: z.email("Email inválido").optional().nullable(),
  ra: z.string().optional().nullable(),
  avatar: z.string().url("URL de avatar inválida").optional().nullable(),
  avatarId: z.string().optional().nullable(),
  isLeader: z.boolean().default(false),
});

const objectIdField = z.string().refine((v) => Types.ObjectId.isValid(v), {
  message: "ID inválido",
});

export const CreateProjectDto = z.object({
  name: z.string().min(1, "Nome obrigatório").max(150),
  description: z.string().max(1000).optional(),
  image: ProjectImageDto,
  groupMembers: z
    .array(ProjectGroupMemberDto)
    .min(1, "Pelo menos um membro é obrigatório"),
  disciplineIds: z.array(objectIdField).optional(),
});

export const UpdateProjectDto = z
  .object({
    name: z.string().min(1).max(150).optional(),
    description: z.string().max(1000).optional(),
    image: ProjectImageDto,
    groupMembers: z.array(ProjectGroupMemberDto).min(1).optional(),
    disciplineIds: z.array(objectIdField).optional(),
    submissionDate: z.string().datetime({ offset: true }).optional().nullable(),
  })
  .refine((data) => Object.values(data).some((v) => v !== undefined), {
    message: "Nenhum campo para atualizar.",
  });

// Bulk delete/archive — mesmo padrão de DeleteManyDisciplinesDto.
export const BulkProjectIdsDto = z.object({
  ids: z.array(objectIdField).min(1, "Informe ao menos um id").max(50),
});

// Importação CSV: disciplinas por nome (resolvidas/criadas no servidor), sem imagem.
export const ImportProjectsDto = z.object({
  items: z
    .array(
      CreateProjectDto.omit({ image: true, disciplineIds: true }).extend({
        groupMembers: z.array(ProjectGroupMemberDto).min(1, "Pelo menos um membro é obrigatório").max(100),
        disciplineNames: z.array(z.string().trim().min(1).max(100)).max(30).optional(),
      }),
    )
    .min(1, "Informe ao menos um projeto")
    .max(500),
});

export type CreateProjectInput = z.infer<typeof CreateProjectDto>;
export type ImportProjectsInput = z.infer<typeof ImportProjectsDto>;
export type UpdateProjectInput = z.infer<typeof UpdateProjectDto>;
export type BulkProjectIdsInput = z.infer<typeof BulkProjectIdsDto>;
