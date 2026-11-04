import { z } from "zod";

// Usado apenas em UpdateEventInfoDto (payload aninhado de edição)
const EventImageDto = z
  .object({
    url: z.string().url("URL de imagem inválida"),
    imageId: z.string().nullable().default(null),
  })
  .optional()
  .nullable();

const LocationSchema = z.object({
  name: z.string().optional(),
  address: z.string().optional(),
  latitude: z.number().optional(),
  longitude: z.number().optional(),
});

// Qualquer campo opcional do domínio period/slot aceita null como sinônimo
// de "sem valor" — forms controlados (React Hook Form / <input> vazio, campo
// numérico limpo, reset()) emitem null com frequência pra campo vazio, e é
// mais barato o backend absorver isso na borda do que forçar o frontend a
// nunca mandar null. Sempre normalizado para undefined internamente (nunca
// persiste nem retorna null). NÃO usar em campos genuinamente obrigatórios
// (id do slot, startTime/endTime, date do single, weekdays do weekly) nem em
// EventPeriod.endDate, onde null é um estado de negócio distinto de ausente.
function nullableOptional<T extends z.ZodTypeAny>(schema: T) {
  return schema.nullable().optional().transform((v) => v ?? undefined);
}

// Espelha EventPeriodSlot (@app-types/features/period/period.types) — union
// discriminada por recurrence, mesma exigência já validada no Mongoose
// (SlotSchema.pre('validate')), agora também no Zod para erro 400 legível.
const SlotMetaSchema = z.object({
  title: nullableOptional(z.string()),
  description: nullableOptional(z.string()),
  location: nullableOptional(z.string()),
  isVirtual: nullableOptional(z.boolean()),
});

const BaseSlotFields = {
  id: z.string().min(1),
  startTime: z.string().min(1, "Horário de início é obrigatório"),
  endTime: z.string().min(1, "Horário de término é obrigatório"),
  timezone: nullableOptional(z.string()),
  effectiveStartDate: nullableOptional(z.string()),
  effectiveEndDate: nullableOptional(z.string()),
  interval: nullableOptional(z.number().int().positive()),
  excludedDates: nullableOptional(z.array(z.string())),
  includedDates: nullableOptional(z.array(z.string())),
  meta: nullableOptional(SlotMetaSchema),
};

const SingleSlotSchema = z.object({
  ...BaseSlotFields,
  recurrence: z.literal("single"),
  date: z.string().min(1, "Data é obrigatória para recorrência única"),
});

const DailySlotSchema = z.object({
  ...BaseSlotFields,
  recurrence: z.literal("daily"),
  weekdays: nullableOptional(z.array(z.number().int().min(0).max(6))),
});

const WeeklySlotSchema = z.object({
  ...BaseSlotFields,
  recurrence: z.literal("weekly"),
  weekdays: z
    .array(z.number().int().min(0).max(6))
    .min(1, "weekdays é obrigatório para recorrência semanal"),
});

const EventPeriodSlotSchema = z.discriminatedUnion("recurrence", [
  SingleSlotSchema,
  DailySlotSchema,
  WeeklySlotSchema,
]);

// Usado por CreateEventDto e UpdateEventInfoDto.
export const PeriodSchema = z.object({
  id: nullableOptional(z.string()),
  // null é tratado como sinônimo de ausente (form vazio manda null) e
  // normalizado para undefined — "período ainda não configurado". endDate
  // continua nullable e NÃO é normalizado — período aberto (null) é um
  // estado de negócio real e distinto de "ainda não configurado" (ausente).
  startDate: nullableOptional(z.string()),
  endDate: z.string().nullable().optional(),
  timezone: nullableOptional(z.string()),
  slots: z.array(EventPeriodSlotSchema).optional(),
  excludedDates: nullableOptional(z.array(z.string())),
  meta: nullableOptional(
    z.object({
      name: nullableOptional(z.string()),
      description: nullableOptional(z.string()),
      defaultLocation: nullableOptional(z.string()),
    }),
  ),
});

const DisciplineCreateSchema = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string().optional(),
  isTemplate: z.boolean().optional(),
  templateId: z.string().optional(),
});

const SimpleProjectSchema = z.object({
  tempId: z.string(),
  name: z.string(),
  leaderName: z.string().max(100).optional(),
});

// Alinhado com CreateEventFormValues do frontend
export const CreateEventDto = z.object({
  name: z.string().min(3, "Nome deve ter no mínimo 3 caracteres").max(120, "Nome deve ter no máximo 120 caracteres"),
  shortDescription: z.string().max(160, "Resumo deve ter no máximo 160 caracteres").optional().nullable(),
  // Campos planos de imagem — backend constrói { url, imageId } internamente
  imageUrl: z.string().optional().nullable(),
  imageId: z.string().optional().nullable(),
  // Campos planos de localização
  locationName: z.string().optional().nullable(),
  address: z.string().optional().nullable(),
  organizerIds: z.array(z.string()).optional().default([]),
  memberIds: z.array(z.string()).optional().default([]),
  period: PeriodSchema.optional(),
  disciplines: z.array(DisciplineCreateSchema).optional(),
  projects: z.array(SimpleProjectSchema).optional(),
  settings: z.record(z.string(), z.unknown()).optional(),
});

export type CreateEventInput = z.infer<typeof CreateEventDto>;

export interface CreateEventResponse {
  id: string;
  name: string;
  slug: string;
  // itens do painel de criação (membros/disciplinas/projetos) que não puderam ser criados
  warnings?: string[];
}

export const UpdateEventInfoDto = z.object({
  name: z.string().min(3).max(120).optional(),
  shortDescription: z.string().max(160).optional(),
  description: z.string().optional(),
  period: PeriodSchema.optional(),
  location: LocationSchema.optional(),
  image: EventImageDto,
});

export type UpdateEventInfoInput = z.infer<typeof UpdateEventInfoDto>;
