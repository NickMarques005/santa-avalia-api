import { z } from "zod";
import { Types } from "mongoose";

const objectIdField = z.string().refine((v) => Types.ObjectId.isValid(v), {
  message: "ID inválido",
});

// `null` explícito limpa o override (volta a herdar do slot); campo ausente
// não mexe no valor atual — distinção intencional (RDN §1).
export const UpdateEventSessionDto = z
  .object({
    title: z.string().nullable().optional(),
    description: z.string().nullable().optional(),
    location: z.string().nullable().optional(),
    isVirtual: z.boolean().nullable().optional(),
  })
  .refine((data) => Object.keys(data).some((k) => data[k as keyof typeof data] !== undefined), {
    message: "Nenhum campo para atualizar.",
  });

export const AssignFormAssignmentsDto = z.object({
  formAssignmentIds: z.array(objectIdField).min(1, "Informe ao menos um formAssignmentId."),
});

// Mesmos três estados de `getSessionStatus.helper.ts` no frontend (RDN §2/§4).
export const EventSessionStatusEnum = z.enum(["upcoming", "ongoing", "ended"]);

export const ListEventSessionsQueryDto = z.object({
  search: z.string().trim().min(1).optional(),
  status: EventSessionStatusEnum.optional(),
});

export type UpdateEventSessionInput = z.infer<typeof UpdateEventSessionDto>;
export type AssignFormAssignmentsInput = z.infer<typeof AssignFormAssignmentsDto>;
export type EventSessionStatus = z.infer<typeof EventSessionStatusEnum>;
export type ListEventSessionsQueryInput = z.infer<typeof ListEventSessionsQueryDto>;
