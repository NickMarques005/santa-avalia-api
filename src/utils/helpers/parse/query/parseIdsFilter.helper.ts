import { Request } from "express";
import { Types } from "mongoose";

/**
 * Parseia `?ids=id1,id2,id3` em array de ObjectIds válidos (ids inválidos são
 * descartados silenciosamente). Retorna null quando o param não veio ou
 * nenhum id sobrou válido — usado para distinguir "sem filtro" de "filtro vazio".
 */
export function parseIdsFilter(req: Request): string[] | null {
  const raw = req.query.ids;
  if (!raw || typeof raw !== "string") return null;
  const ids = raw
    .split(",")
    .map((id) => id.trim())
    .filter((id) => id.length > 0 && Types.ObjectId.isValid(id));
  return ids.length > 0 ? ids : null;
}
