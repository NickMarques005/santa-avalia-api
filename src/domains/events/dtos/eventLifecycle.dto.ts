import { z } from "zod";

/** Motivo obrigatório nas ações que mudam o que os participantes esperam do evento (ficará no histórico e no aviso). */
const reasonField = z
  .string({ error: "Informe o motivo." })
  .trim()
  .min(3, "Informe o motivo (mínimo de 3 caracteres).")
  .max(500, "O motivo pode ter no máximo 500 caracteres.");

/** `POST /events/:id/complete` — `acknowledgePending` confirma que há avaliações abertas e que elas serão anuladas. */
export const CompleteEventDto = z.object({
  acknowledgePending: z.boolean().optional().default(false),
});

/** `POST /events/:id/extend` — `newEndAt` em ISO 8601 (com `Z` ou offset); o serviço valida contra o fim atual. */
export const ExtendEventDto = z.object({
  newEndAt: z.string({ error: "Informe o novo término." }).datetime({ offset: true, message: "Data de término inválida." }),
  reason: reasonField,
});

/** `POST /events/:id/cancel`. */
export const CancelEventDto = z.object({
  reason: reasonField,
});

export type CompleteEventInput = z.infer<typeof CompleteEventDto>;
export type ExtendEventInput = z.infer<typeof ExtendEventDto>;
export type CancelEventInput = z.infer<typeof CancelEventDto>;
