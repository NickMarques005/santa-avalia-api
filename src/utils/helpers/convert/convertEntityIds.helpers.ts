import { Types } from "mongoose";

/**
 * Converte array de strings (prováveis ObjectId strings) para ObjectId[]
 * Retorna objeto com objectIds e invalid[] (strings inválidas).
 */
export function toObjectIdArray(
  arr?: string[] | undefined
): { objectIds: Types.ObjectId[]; invalid: string[] } {
  if (!Array.isArray(arr)) return { objectIds: [], invalid: [] };

  const objectIds: Types.ObjectId[] = [];
  const invalid: string[] = [];

  for (const raw of arr) {
    const s = String(raw ?? "").trim();
    if (!s) continue;
    if (Types.ObjectId.isValid(s)) {
      objectIds.push(new Types.ObjectId(s));
    } else {
      invalid.push(s);
    }
  }

  // dedupe
  const seen = new Set<string>();
  const uniq: Types.ObjectId[] = [];
  for (const oid of objectIds) {
    const k = String(oid);
    if (!seen.has(k)) {
      seen.add(k);
      uniq.push(oid);
    }
  }

  return { objectIds: uniq, invalid };
}