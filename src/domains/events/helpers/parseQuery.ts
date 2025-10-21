import { EventStatus, normalizeStatuses } from "@app-types/features/event/event.structure.types";
import { Request } from "express";

/**
 * Parseia status query param em array de EventStatus.
 *
 * Aceita:
 *  - ?status=upcoming
 *  - ?status=upcoming,completed
 *  - ?status=upcoming&status=completed (express converte para array)
 */
export function parseEventStatuses(req: Request): EventStatus[] | undefined {
  return normalizeStatuses(req.query.status as string | string[] | null);
}