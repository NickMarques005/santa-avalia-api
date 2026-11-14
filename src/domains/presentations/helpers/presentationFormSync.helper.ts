import { createHash } from "crypto";

/** Campos da origem que, se mudarem, deixam a cópia da apresentação desatualizada. */
export interface FormContentSource {
  title?: string | null;
  description?: string | null;
  header?: unknown;
  sections?: unknown;
  scoring?: unknown;
  settings?: { evaluation?: Record<string, unknown> | null } | null;
}

// `_id`/datas mudam a cada gravação sem mudar o conteúdo — fora do hash para não acusar "desatualizado" à toa.
const IGNORED_KEYS = new Set(["_id", "id", "createdAt", "updatedAt"]);

const stable = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(stable);
  if (value && typeof value === "object") {
    if (value instanceof Date) return value.toISOString();
    if (typeof (value as { toHexString?: unknown }).toHexString === "function") return String(value);
    return Object.keys(value as Record<string, unknown>)
      .filter((key) => !IGNORED_KEYS.has(key) && (value as Record<string, unknown>)[key] !== undefined)
      .sort()
      .reduce<Record<string, unknown>>((acc, key) => {
        acc[key] = stable((value as Record<string, unknown>)[key]);
        return acc;
      }, {});
  }
  return value;
};

/**
 * Impressão digital do conteúdo de um form da biblioteca. `allowGeneralComment` fica de fora: a apresentação
 * sobrescreve esse campo na cópia, então mudá-lo na origem não muda nada para os avaliadores.
 */
export const computeFormContentHash = (form: FormContentSource): string => {
  const { allowGeneralComment: _ignored, ...evaluation } = form.settings?.evaluation ?? {};
  const content = stable({
    title: form.title ?? "",
    description: form.description ?? "",
    header: form.header ?? null,
    sections: form.sections ?? [],
    scoring: form.scoring ?? null,
    evaluation,
  });
  return createHash("sha1").update(JSON.stringify(content)).digest("hex");
};

export interface PresentationCopyState {
  originContentHash?: string | null;
  createdAt?: Date | string | null;
}

export interface FormOriginState extends FormContentSource {
  status?: string | null;
  isDeleted?: boolean | null;
  updatedAt?: Date | string | null;
}

/** A origem ainda pode gerar cópia nova (existe, publicada, não arquivada). */
export const isOriginAvailable = (origin: FormOriginState | null | undefined): origin is FormOriginState =>
  !!origin && !origin.isDeleted && origin.status === "published";

/**
 * A cópia está atrás da origem? Com hash gravado, compara conteúdo; cópia antiga (sem hash) cai na comparação de
 * datas — pode acusar mudança que não mexeu no conteúdo, e a primeira atualização já grava o hash.
 */
export const isPresentationCopyOutdated = (copy: PresentationCopyState, origin: FormOriginState | null | undefined): boolean => {
  if (!isOriginAvailable(origin)) return false;
  if (copy.originContentHash) return copy.originContentHash !== computeFormContentHash(origin);
  if (!copy.createdAt || !origin.updatedAt) return false;
  return new Date(origin.updatedAt).getTime() > new Date(copy.createdAt).getTime();
};
