import { GlobalSorterValue, isValidSorterValue } from "@app-types/controls/sorter.types";
import { Request } from "express";

/**
 * Parseia um sort (aceita string). Retorna GlobalSorterValue | undefined.
 */
export function parseSort(req: Request): GlobalSorterValue | undefined {
  const raw = req.query.sort as string | undefined;
  if (!raw) return undefined;
  const normalized = String(raw).trim();
  return isValidSorterValue(normalized) ? (normalized as GlobalSorterValue) : undefined;
}

