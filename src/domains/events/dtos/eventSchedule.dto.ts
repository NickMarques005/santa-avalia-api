import { z } from "zod";

export const GenerateScheduleDto = z.object({
  windowStart: z.string().datetime({ offset: true, message: "windowStart deve ser ISO 8601 com offset." }),
  windowEnd: z.string().datetime({ offset: true, message: "windowEnd deve ser ISO 8601 com offset." }),
});

const EventScheduleMetaDto = z.object({
  location: z.string().max(300).optional().nullable(),
  meetingLink: z.string().url("URL inválida").optional().nullable(),
  note: z.string().max(1000).optional().nullable(),
}).passthrough();

export const UpdateScheduleDto = z
  .object({
    status: z
      .enum(["scheduled", "started", "completed", "cancelled", "failed"])
      .optional(),
    meta: EventScheduleMetaDto.optional().nullable(),
  })
  .refine((data) => Object.values(data).some((v) => v !== undefined), {
    message: "Nenhum campo para atualizar.",
  });

export type GenerateScheduleInput = z.infer<typeof GenerateScheduleDto>;
export type UpdateScheduleInput = z.infer<typeof UpdateScheduleDto>;
