import { EventStatus, normalizeStatuses } from "@app-types/features/event/event.structure.types";
import { Request } from "express";

/**
 * Parseia status query param em um único EventStatus.
 * Seleção de status é sempre um valor por vez — se vier mais de um, usa o primeiro válido.
 */
export function parseEventStatus(req: Request): EventStatus | undefined {
  const raw = req.query.status as string | string[] | null;
  return normalizeStatuses(raw)?.[0];
}