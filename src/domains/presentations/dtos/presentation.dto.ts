import { z } from "zod";
import { Types } from "mongoose";

const objectIdField = z.string().refine((v) => Types.ObjectId.isValid(v), {
  message: "ID inválido",
});

const PresentationImageDto = z.object({
  url: z.string().url("URL inválida"),
  imageId: z.string().min(1),
});

const PresentationPeriodDto = z.object({
  startDate: z.string().datetime({ offset: true }).optional().nullable(),
  endDate: z.string().datetime({ offset: true }).optional().nullable(),
  timezone: z.string().max(60).optional().nullable(),
});

/** Parcial: só as chaves enviadas mudam (merge por caminho no service). */
export const PresentationSettingsDto = z
  .object({
    evaluation: z
      .object({
        mode: z.enum(["free", "sequential"]).optional(),
        projectTimerMinutes: z.number().int().min(1).max(180).nullable().optional(),
        allowEditAfterSubmit: z.boolean().optional(),
      })
      .strict()
      .optional(),
    grading: z
      .object({
        maxGrade: z.number().int().min(1).max(1000).optional(),
        // Maior que zero; o limite superior (abaixo da nota máxima) é checado no service, contra o valor salvo.
        passingGrade: z.number().positive().max(1000).nullable().optional(),
        syncFormGrades: z.boolean().optional(),
        formWeights: z
          .array(z.object({ formId: objectIdField, weight: z.number().min(0).max(100) }))
          .max(20)
          .nullable()
          .optional(),
      })
      .strict()
      .optional(),
    forms: z.object({ allowGeneralComment: z.boolean().nullable().optional() }).strict().optional(),
  })
  .strict();

export const CreatePresentationDto = z.object({
  name: z.string().min(3, "Nome deve ter no mínimo 3 caracteres").max(120),
  description: z.string().max(1000).optional().nullable(),
  image: PresentationImageDto.optional().nullable(),
  period: PresentationPeriodDto.optional().nullable(),
});

export const UpdatePresentationDto = z
  .object({
    name: z.string().min(3).max(120).optional(),
    description: z.string().max(1000).optional().nullable(),
    image: PresentationImageDto.optional().nullable(),
    period: PresentationPeriodDto.optional().nullable(),
    settings: PresentationSettingsDto.optional(),
  })
  .refine((data) => Object.values(data).some((v) => v !== undefined), {
    message: "Nenhum campo para atualizar.",
  });

/** Condução do modo "um projeto por vez": liberar um projeto (vira a vez) ou encerrar a vez atual. */
export const PresentationTurnDto = z.discriminatedUnion("action", [
  z.object({ action: z.literal("release"), projectId: objectIdField }),
  z.object({ action: z.literal("end") }),
]);

// Vários de uma vez (seleção múltipla no painel de membros).
export const AddParticipantDto = z.object({
  userIds: z.array(objectIdField).min(1).max(50),
});

export type CreatePresentationInput = z.infer<typeof CreatePresentationDto>;
export type UpdatePresentationInput = z.infer<typeof UpdatePresentationDto>;
export type PresentationSettingsInput = z.infer<typeof PresentationSettingsDto>;
export type PresentationTurnInput = z.infer<typeof PresentationTurnDto>;
export type AddParticipantInput = z.infer<typeof AddParticipantDto>;
