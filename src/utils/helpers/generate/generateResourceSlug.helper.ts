import { v4 as uuidv4 } from "uuid";

/**
 * Normaliza o nome:
 *  - remove acentos (NFD + remoção de marks)
 *  - remove caracteres não alfanuméricos (mantém espaços e hífens)
 *  - troca espaços por hífens, multiple hyphens collapsed
 *  - lower case
 * Em seguida anexa um sufixo curto do uuid para garantir unicidade.
 */
export function generateEventSlug(name: string, uuidLen = 8): string {
  if (!name || typeof name !== "string") {
    const suffix = uuidv4().replace(/-/g, "").slice(0, uuidLen);
    return `event-${suffix}`;
  }

  const normalized = name
    // normalize to decompose diacritics
    .normalize("NFD")
    // remove combining diacritical marks
    .replace(/[\u0300-\u036f]/g, "")
    // remove any char that is not letter/number/space/hyphen
    .replace(/[^0-9A-Za-z\s-]/g, "")
    // collapse multiple spaces to single
    .trim()
    .replace(/\s+/g, "-")
    // collapse multiple hyphens
    .replace(/-+/g, "-")
    .toLowerCase();

  const suffix = uuidv4().replace(/-/g, "").slice(0, uuidLen);
  return `${normalized || "event"}-${suffix}`;
}

export default generateEventSlug;