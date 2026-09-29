import { v4 as uuidv4 } from "uuid";

/**
 * Normaliza o nome:
 *  - remove acentos (NFD + remoção de marks)
 *  - remove caracteres não alfanuméricos (mantém espaços e hífens)
 *  - troca espaços por hífens, multiple hyphens collapsed
 *  - lower case
 * Em seguida anexa um sufixo curto (hash). Se `existingHash` for informado, ele é
 * reaproveitado em vez de gerar um novo — isso mantém a parte final da URL estável
 * mesmo quando o nome do recurso é regenerado (ver RDN de slugs).
 */
export function generateEventSlug(
  name: string,
  existingHash?: string,
  uuidLen = 8,
): string {
  const suffix = existingHash ?? uuidv4().replace(/-/g, "").slice(0, uuidLen);

  if (!name || typeof name !== "string") {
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

  return `${normalized || "event"}-${suffix}`;
}

/**
 * Extrai o hash (último segmento após o último hífen) de um slug já gerado por
 * `generateEventSlug`, para reaproveitá-lo em uma regeneração.
 */
export function extractSlugHash(slug: string): string {
  const partes = slug.split("-");
  return partes[partes.length - 1];
}

export default generateEventSlug;