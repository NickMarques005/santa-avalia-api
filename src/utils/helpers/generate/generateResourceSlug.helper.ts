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

  return `${normalizeSlugBase(name) || "event"}-${suffix}`;
}

/** Limite da parte do nome no slug de projeto (RDN de slugs \u00a72.3). */
const PROJECT_SLUG_MAX_BASE_LENGTH = 60;

/**
 * Slug de projeto: mesmo formato `{nome-normalizado}-{hash8}` do evento, mas com a
 * parte do nome truncada em 60 caracteres (RDN \u00a72.3). O hash \u00e9 reaproveitado quando
 * informado, para a URL continuar parcialmente est\u00e1vel ap\u00f3s um rename.
 */
export function generateProjectSlug(
  name: string,
  existingHash?: string,
  uuidLen = 8,
): string {
  const suffix = existingHash ?? uuidv4().replace(/-/g, "").slice(0, uuidLen);
  const base =
    typeof name === "string"
      ? normalizeSlugBase(name).slice(0, PROJECT_SLUG_MAX_BASE_LENGTH).replace(/-+$/g, "")
      : "";

  return `${base || "projeto"}-${suffix}`;
}

/** Normaliza\u00e7\u00e3o compartilhada: sem acento, s\u00f3 [a-z0-9-], espa\u00e7os viram h\u00edfen. */
function normalizeSlugBase(name: string): string {
  return (
    name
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
      .toLowerCase()
  );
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