import { z } from "zod";

/** Mínimo de caracteres para buscar (abaixo disso o endpoint responde grupos vazios, sem ir ao banco). */
export const SEARCH_MIN_CHARS = 2;

export const SEARCH_TYPES = ["events", "projects", "forms", "reports", "evaluations"] as const;
export type SearchType = (typeof SEARCH_TYPES)[number];

export const SearchQueryDto = z.object({
  q: z.string().trim().max(100).default(""),
  /** Grupos pedidos, separados por vírgula (`events,forms`). Vazio = todos. */
  types: z
    .string()
    .optional()
    .transform((raw) => {
      const wanted = (raw ?? "").split(",").map((t) => t.trim()).filter(Boolean);
      const valid = SEARCH_TYPES.filter((t) => wanted.includes(t));
      return valid.length > 0 ? valid : [...SEARCH_TYPES];
    }),
  /** Itens por grupo. */
  limit: z.coerce.number().int().min(1).max(10).default(5),
});
export type SearchQuery = z.infer<typeof SearchQueryDto>;

export interface SearchEventItem {
  id: string;
  name: string;
  imageUrl: string | null;
  status: string | null;
}
export interface SearchProjectItem {
  id: string;
  name: string;
  avatarUrl: string | null;
  eventId: string;
  eventName: string | null;
}
export interface SearchFormItem {
  id: string;
  title: string;
  status: string | null;
  /** Form de evento: o front leva quem não edita para o detalhe em Recursos do evento. */
  eventId: string | null;
  /** Mesma régua do form-builder (dono do avulso; `canManageResources` no evento). */
  canEdit: boolean;
}
export interface SearchReportItem {
  id: string;
  title: string;
  format: string | null;
}

/** Avaliação não tem nome: busca pelo projeto. `isMine` = o usuário é o avaliador; senão, ele gerencia o evento. */
export interface SearchEvaluationItem {
  id: string;
  projectName: string;
  eventName: string | null;
  isMine: boolean;
}

export interface SearchResult {
  events: SearchEventItem[];
  projects: SearchProjectItem[];
  forms: SearchFormItem[];
  reports: SearchReportItem[];
  evaluations: SearchEvaluationItem[];
}
