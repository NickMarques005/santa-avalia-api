import { z } from "zod";
import { PublicEventItem } from "./publicEvent.dto";
import { PublicProjectItem } from "./publicProject.dto";

/** Mínimo de caracteres para buscar (abaixo disso o endpoint responde grupos vazios, sem ir ao banco). */
export const PUBLIC_SEARCH_MIN_CHARS = 2;

export const PublicSearchQueryDto = z.object({
  q: z.string().trim().max(100).default(""),
  /** Itens por grupo (eventos e projetos). */
  limit: z.coerce.number().int().min(1).max(10).default(5),
});
export type PublicSearchQuery = z.infer<typeof PublicSearchQueryDto>;

export interface PublicSearchResult {
  events: PublicEventItem[];
  projects: PublicProjectItem[];
}
