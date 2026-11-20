/**
 * Busca insensível a acento e a caixa para o MongoDB.
 *
 * O `$regex` do Mongo não ignora diacríticos ("matematica" não casa com
 * "Matemática"), e collation não vale para `$regex`. Em vez de exigir um campo
 * normalizado no schema, o termo vira um padrão em que cada letra com variantes
 * acentuadas é trocada por uma classe de caracteres (`a` → `[aàáâãäå]`).
 * O restante é escapado, então o termo do usuário nunca vira regex (sem
 * injeção / ReDoS por entrada controlada).
 */

const ACCENT_VARIANTS: Record<string, string> = {
  a: "aàáâãäå",
  e: "eèéêë",
  i: "iìíîï",
  o: "oòóôõö",
  u: "uùúûü",
  c: "cç",
  n: "nñ",
  y: "yýÿ",
};

const escapeRegexChar = (char: string): string => char.replace(/[.*+?^${}()|[\]\\\/-]/g, "\\$&");

/** Remove acentos e baixa a caixa: base canônica do termo digitado. */
const foldTerm = (term: string): string =>
  term
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();

/** Chave de comparação de nomes ("  Matemática " ≡ "matematica"): sem acento, sem caixa, espaços colapsados. */
export const nameKey = (name: string): string => foldTerm(name.trim()).replace(/\s+/g, " ");

/**
 * Converte o termo no padrão de regex (string, sem delimitadores).
 * Espaços consecutivos viram `\s+`. Termo vazio devolve string vazia.
 */
export function buildAccentInsensitivePattern(term: string): string {
  const folded = foldTerm(term.trim());
  if (!folded) return "";

  return Array.from(folded)
    .map((char) => {
      if (/\s/.test(char)) return "\\s+";
      const variants = ACCENT_VARIANTS[char];
      return variants ? `[${variants}]` : escapeRegexChar(char);
    })
    .join("")
    .replace(/(\\s\+)+/g, "\\s+");
}

/**
 * Operador pronto para usar em um filtro do Mongo:
 * `{ name: accentInsensitiveRegex(search) }`. Devolve `null` para termo vazio
 * (o chamador simplesmente não aplica o filtro).
 */
export function accentInsensitiveRegex(
  term: string | undefined | null,
): { $regex: string; $options: "i" } | null {
  if (!term) return null;
  const pattern = buildAccentInsensitivePattern(term);
  return pattern ? { $regex: pattern, $options: "i" } : null;
}
