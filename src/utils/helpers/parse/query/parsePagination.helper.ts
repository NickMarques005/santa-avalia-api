import { Request } from "express";

/**
 * Parseia paginação segura.
 */
export function parsePageLimit(req: Request) {
  const page = Math.max(1, Number(req.query.page ?? 1) || 1);
  const limit = Math.min(100, Math.max(1, Number(req.query.limit ?? 10) || 10));
  return { page, limit };
}