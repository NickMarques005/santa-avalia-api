import { z } from "zod";

/** Teto de itens por página em toda a API pública (rota sem login: não deixa pedir listas enormes). */
export const PUBLIC_MAX_PAGE_SIZE = 50;

export const publicPageField = z.coerce.number().int().min(1).default(1);

export const publicLimitField = (defaultLimit: number) =>
  z.coerce.number().int().min(1).max(PUBLIC_MAX_PAGE_SIZE).default(defaultLimit);

/** Busca livre: trim, teto de tamanho e string vazia vira "sem busca". */
export const publicSearchField = z
  .string()
  .trim()
  .max(100)
  .optional()
  .transform((value) => (value ? value : undefined));

/** `:slug` da rota. Formato inválido não é erro 400: o service responde 404 genérico. */
export const PublicSlugParamDto = z.object({
  slug: z.string().trim().min(1).max(200),
});
export type PublicSlugParam = z.infer<typeof PublicSlugParamDto>;

/** Formato do slug gerado pelo backend (`{nome}-{hash8}`): minúsculas, dígitos e hífen. */
export const PUBLIC_SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/**
 * Retorno padrão dos services de lista (docs/PAGINATION_PATTERN.md): o controller separa
 * `items` (→ `data`) e entrega o restante em `meta` — campos extras (ex.: `sort`) vão junto.
 */
export interface PublicPage<T> {
  items: T[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

export const buildPublicPage = <T>(
  items: T[],
  total: number,
  page: number,
  limit: number,
): PublicPage<T> => ({
  items,
  total,
  page,
  limit,
  totalPages: Math.ceil(total / limit),
});
