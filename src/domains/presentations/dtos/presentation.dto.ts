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
  })
  .refine((data) => Object.values(data).some((v) => v !== undefined), {
    message: "Nenhum campo para atualizar.",
  });

export const AddParticipantDto = z.object({
  userId: objectIdField,
});

export type CreatePresentationInput = z.infer<typeof CreatePresentationDto>;
export type UpdatePresentationInput = z.infer<typeof UpdatePresentationDto>;
export type AddParticipantInput = z.infer<typeof AddParticipantDto>;
