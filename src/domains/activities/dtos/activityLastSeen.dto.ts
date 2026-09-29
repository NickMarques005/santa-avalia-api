import { z } from "zod";

const requireEventIdWhenEventScope = (d: { scope: string; eventId?: string }) =>
  d.scope !== "event" || !!d.eventId;
const eventIdRefineOpts = {
  message: "eventId obrigatório para scope 'event'.",
  path: ["eventId"],
};

export const ActivityLastSeenQueryDto = z
  .object({
    scope: z.enum(["global", "event"]),
    eventId: z.string().optional(),
  })
  .refine(requireEventIdWhenEventScope, eventIdRefineOpts);

export const MarkSeenUpToDto = z
  .object({
    scope: z.enum(["global", "event"]),
    eventId: z.string().optional(),
    activityId: z.string().min(1),
  })
  .refine(requireEventIdWhenEventScope, eventIdRefineOpts);

export const MarkAllSeenDto = z
  .object({
    scope: z.enum(["global", "event"]),
    eventId: z.string().optional(),
  })
  .refine(requireEventIdWhenEventScope, eventIdRefineOpts);

export const ToggleUnmarkedDto = MarkSeenUpToDto;
export const MarkSingleReadDto = MarkSeenUpToDto;

export type MarkSeenUpToInput = z.infer<typeof MarkSeenUpToDto>;
export type MarkAllSeenInput = z.infer<typeof MarkAllSeenDto>;
export type ToggleUnmarkedInput = z.infer<typeof ToggleUnmarkedDto>;
export type MarkSingleReadInput = z.infer<typeof MarkSingleReadDto>;
