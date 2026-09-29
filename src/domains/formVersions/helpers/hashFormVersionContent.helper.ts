import crypto from "crypto";

/**
 * Stringify determinístico (chaves ordenadas recursivamente) — necessário
 * porque `sections`/`settings`/`scoring` são JSON arbitrário (`z.unknown()`)
 * e dois objetos com o mesmo conteúdo podem ter ordem de inserção de chave
 * diferente dependendo de como o client montou o payload.
 */
const stableStringify = (value: unknown): string => {
  if (value === null || typeof value !== "object") return JSON.stringify(value);

  if (Array.isArray(value)) {
    return `[${value.map(stableStringify).join(",")}]`;
  }

  const entries = Object.entries(value as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b));
  return `{${entries.map(([key, val]) => `${JSON.stringify(key)}:${stableStringify(val)}`).join(",")}}`;
};

type VersionContentInput = {
  sections?: unknown;
  header?: unknown;
  theme?: unknown;
  settings?: unknown;
  scoring?: unknown;
  formSnapshot?: { imageId?: string | null } | null;
};

/**
 * Hash do conteúdo "visível" de uma versão — usado pro dedupe no create
 * (RDN Segurança Form Builder, P1.5). Não inclui `title`/`trigger`/metadados:
 * só o que de fato muda a experiência do form.
 */
export const hashFormVersionContent = (content: VersionContentInput): string => {
  const normalized = {
    sections: content.sections ?? null,
    header: content.header ?? null,
    theme: content.theme ?? null,
    settings: content.settings ?? null,
    scoring: content.scoring ?? null,
    formSnapshotImageId: content.formSnapshot?.imageId ?? null,
  };

  return crypto.createHash("sha256").update(stableStringify(normalized)).digest("hex");
};
