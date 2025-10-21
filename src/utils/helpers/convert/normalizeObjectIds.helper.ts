import { Types } from "mongoose";

export type NormalizeObjectIdsResult = {
  objectIds: Types.ObjectId[]; // array limpo de ObjectId
  invalid: string[];          // itens que pareciam strings mas não são ObjectId válidos
  skippedCount: number;       // quantos foram ignorados (null/undefined/empty)
};

/**
 * Normaliza um array misto de identificadores para Types.ObjectId[].
 *
 * Regras:
 * - Se o item é uma instância BSON ObjectId -> usado como-is (preserva)
 * - Se o item é uma string que passa Types.ObjectId.isValid -> convertido para new Types.ObjectId(string)
 * - Se o item é string mas não for ObjectId válido -> adicionado em `invalid`
 * - Se item é null/undefined/"" -> contado em skippedCount (ignoramos)
 *
 * Retorna { objectIds, invalid, skippedCount } para que o chamador decida política (erro / ignorar).
 *
 */
export function normalizeObjectIds(
  inputs?: Array<any> | null
): NormalizeObjectIdsResult {
  const objectIds: Types.ObjectId[] = [];
  const invalid: string[] = [];
  let skippedCount = 0;

  if (!Array.isArray(inputs) || inputs.length === 0) {
    return { objectIds, invalid, skippedCount };
  }

  for (const raw of inputs) {
    if (raw == null) {
      skippedCount++;
      continue;
    }

    // se já é ObjectId (BSON)
    if (typeof raw === "object" && (raw as any)._bsontype === "ObjectID") {
      objectIds.push(raw as Types.ObjectId);
      continue;
    }

    // se for um Number ou outro primitivo, converte pra string
    const s = String(raw).trim();
    if (!s) {
      skippedCount++;
      continue;
    }

    if (Types.ObjectId.isValid(s)) {
      try {
        objectIds.push(new Types.ObjectId(s));
      } catch {
        // em caso raro de falha na construção, marque como invalid
        invalid.push(s);
      }
    } else {
      invalid.push(s);
    }
  }

  // dedupe por string
  const seen = new Set<string>();
  const uniq: Types.ObjectId[] = [];
  for (const oid of objectIds) {
    const key = String(oid);
    if (!seen.has(key)) {
      seen.add(key);
      uniq.push(oid);
    }
  }

  return { objectIds: uniq, invalid, skippedCount };
}