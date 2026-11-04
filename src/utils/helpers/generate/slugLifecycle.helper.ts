import { extractSlugHash } from "./generateResourceSlug.helper";

export interface ResolveSlugOnRenameInput {
  currentSlug: string;
  /** Slugs antigos já arquivados (usados para redirecionar links compartilhados). */
  history?: string[];
  newName: string;
  /** Só um recurso já publicado precisa preservar o slug antigo (ninguém tem o link de um rascunho). */
  wasPublished: boolean;
  /** Gerador do recurso (`generateEventSlug`/`generateProjectSlug`); recebe o hash a preservar. */
  generate: (name: string, existingHash: string) => string;
}

export interface ResolveSlugOnRenameResult {
  slug: string;
  slugHistorico: string[];
  /** `false` quando o novo nome normaliza para o mesmo slug (caixa/pontuação) — nada a gravar. */
  changed: boolean;
}

/**
 * Ciclo de vida do slug ao renomear (RDN de slugs §2.4):
 *  - regenera a parte do nome mantendo o hash;
 *  - arquiva o slug anterior no histórico só se o recurso já estava publicado;
 *  - mudança trivial que normaliza para o mesmo slug não gera redirect;
 *  - o slug atual nunca permanece no próprio histórico (evita redirect para si mesmo
 *    quando o nome volta a um valor anterior).
 * Função pura: o chamador decide persistir.
 */
export function resolveSlugOnRename({
  currentSlug,
  history = [],
  newName,
  wasPublished,
  generate,
}: ResolveSlugOnRenameInput): ResolveSlugOnRenameResult {
  const next = generate(newName, extractSlugHash(currentSlug));

  if (next === currentSlug) {
    return { slug: currentSlug, slugHistorico: history, changed: false };
  }

  const archived =
    wasPublished && !history.includes(currentSlug) ? [...history, currentSlug] : history;

  return {
    slug: next,
    slugHistorico: archived.filter((slug) => slug !== next),
    changed: true,
  };
}
