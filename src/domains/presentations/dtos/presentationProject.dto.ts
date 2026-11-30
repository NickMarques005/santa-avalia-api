import { z } from "zod";

const PresentationProjectMemberDto = z.object({
  name: z.string().min(1, "Nome do membro obrigatório"),
  email: z.string().email("Email inválido").optional().nullable(),
  ra: z.string().optional().nullable(),
  isLeader: z.boolean().default(false),
});

const PresentationImageDto = z.object({
  url: z.string().url("URL inválida"),
  imageId: z.string().min(1),
});

export const CreatePresentationProjectDto = z.object({
  name: z.string().min(2, "Nome deve ter no mínimo 2 caracteres").max(120),
  description: z.string().max(1000).optional().nullable(),
  image: PresentationImageDto.optional().nullable(),
  groupMembers: z.array(PresentationProjectMemberDto).optional(),
  disciplineIds: z.array(z.string().min(1)).max(100).optional(),
});

export const UpdatePresentationProjectDto = z
  .object({
    name: z.string().min(2).max(120).optional(),
    description: z.string().max(1000).optional().nullable(),
    image: PresentationImageDto.optional().nullable(),
    groupMembers: z.array(PresentationProjectMemberDto).optional(),
    disciplineIds: z.array(z.string().min(1)).max(100).optional(),
  })
  .refine((data) => Object.values(data).some((v) => v !== undefined), {
    message: "Nenhum campo para atualizar.",
  });

/** Conjunto final de projetos da disciplina (substitui o anterior; [] desvincula todos). */
export const SetPresentationDisciplineProjectsDto = z.object({
  projectIds: z.array(z.string().min(1)).max(500),
});

/** Cópias a atualizar; omitido/vazio = todas as desatualizadas. */
export const SyncPresentationFormsDto = z.object({
  formIds: z.array(z.string().min(1)).max(100).optional(),
});

export const LinkPresentationProjectFormDto = z.object({
  formId: z.string().min(1, "formId obrigatório"),
});

/** Vínculo em lote: `projectIds` ausente = todos os projetos da apresentação. */
export const LinkPresentationFormsDto = z.object({
  formId: z.string().min(1, "formId obrigatório"),
  projectIds: z.array(z.string().min(1)).min(1).max(2000).optional(),
});

// Importação CSV: mesmo formato do evento (disciplinas por nome), membros opcionais como no create.
export const ImportPresentationProjectsDto = z.object({
  items: z
    .array(
      CreatePresentationProjectDto.omit({ image: true, disciplineIds: true }).extend({
        groupMembers: z.array(PresentationProjectMemberDto).max(100).optional(),
        disciplineNames: z.array(z.string().trim().min(1).max(100)).max(30).optional(),
      }),
    )
    .min(1, "Informe ao menos um projeto")
    .max(500),
});

export type CreatePresentationProjectInput = z.infer<typeof CreatePresentationProjectDto>;
export type ImportPresentationProjectsInput = z.infer<typeof ImportPresentationProjectsDto>;
export type UpdatePresentationProjectInput = z.infer<typeof UpdatePresentationProjectDto>;
