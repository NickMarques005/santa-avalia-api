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
  // Query string chega como texto: "true" = só desatualizadas, "false" = só as atuais.
  orphaned: z
    .enum(["true", "false"])
    .transform((v) => v === "true")
    .optional(),
});

export const DeleteEventSessionQueryDto = z.object({
  discardAssignments: z
    .enum(["true", "false"])
    .transform((v) => v === "true")
    .optional(),
});

// Só estes campos são "dado do usuário" da sessão. `timezone/startsAt/endsAt/slotId/date` são derivados do
// período/slot — copiá-los deixaria a sessão incoerente com o próprio horário.
export const SESSION_COPYABLE_FIELDS = ["title", "description", "location", "isVirtual"] as const;
export type SessionCopyableField = (typeof SESSION_COPYABLE_FIELDS)[number];

// `assignmentIds: "all"` = todas as designações que a origem tiver NO MOMENTO de colar (usado pelo "sincronizar").
export const PasteEventSessionDto = z
  .object({
    sourceSessionId: objectIdField,
    fields: z.array(z.enum(SESSION_COPYABLE_FIELDS)).default([]),
    assignmentIds: z.union([z.literal("all"), z.array(objectIdField)]).default([]),
    deleteSource: z.boolean().default(false),
    discardAssignments: z.boolean().default(false),
  })
  .refine((d) => d.fields.length > 0 || d.assignmentIds === "all" || d.assignmentIds.length > 0, {
    message: "Informe ao menos um campo ou uma designação para colar.",
  });

export type UpdateEventSessionInput = z.infer<typeof UpdateEventSessionDto>;
export type PasteEventSessionInput = z.infer<typeof PasteEventSessionDto>;
export type AssignFormAssignmentsInput = z.infer<typeof AssignFormAssignmentsDto>;
export type EventSessionStatus = z.infer<typeof EventSessionStatusEnum>;
export type ListEventSessionsQueryInput = z.infer<typeof ListEventSessionsQueryDto>;
