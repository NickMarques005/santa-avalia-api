import { z } from "zod";
import { PublicDisciplineItem } from "./publicEvent.dto";
import { publicLimitField, publicPageField, publicSearchField } from "./publicShared.dto";

/* ───────────────────────── Entrada (query) ───────────────────────── */

export const PUBLIC_PROJECT_SORTS = [
  "dateDesc",
  "dateAsc",
  "nameAsc",
  "nameDesc",
  "gradeDesc",
  "gradeAsc",
] as const;
export type PublicProjectSort = (typeof PUBLIC_PROJECT_SORTS)[number];

/** Máximo de eventos no filtro `events=` (CSV de slugs). */
export const PUBLIC_PROJECT_EVENTS_FILTER_MAX = 20;

/** CSV de slugs → array (sem vazios, sem repetidos, com teto). Slug inexistente só não casa com nada. */
const eventSlugsField = z
  .string()
  .max(PUBLIC_PROJECT_EVENTS_FILTER_MAX * 210)
  .optional()
  .transform((value) => {
    if (!value) return undefined;
    const slugs = [...new Set(value.split(",").map((slug) => slug.trim()).filter(Boolean))];
    return slugs.length > 0 ? slugs.slice(0, PUBLIC_PROJECT_EVENTS_FILTER_MAX) : undefined;
  });

/** Id (ObjectId) de uma disciplina: lista só os projetos que a têm (em eventos que exibem as disciplinas). */
const disciplineIdField = z
  .string()
  .regex(/^[a-f\d]{24}$/i)
  .optional();

export const ListPublicProjectsQueryDto = z.object({
  page: publicPageField,
  limit: publicLimitField(20),
  /** Nome, descrição e nome do evento. */
  search: publicSearchField,
  events: eventSlugsField,
  discipline: disciplineIdField,
  sort: z.enum(PUBLIC_PROJECT_SORTS).default("dateDesc"),
});
export type ListPublicProjectsQuery = z.infer<typeof ListPublicProjectsQueryDto>;

/** Aba "Projetos" do evento: mesmo contrato, sem o filtro `events` e com página menor. */
export const ListPublicEventProjectsQueryDto = z.object({
  page: publicPageField,
  limit: publicLimitField(12),
  search: publicSearchField,
  sort: z.enum(PUBLIC_PROJECT_SORTS).default("dateDesc"),
});
export type ListPublicEventProjectsQuery = z.infer<typeof ListPublicEventProjectsQueryDto>;

export const PublicProjectRankingQueryDto = z.object({
  limit: z.coerce.number().int().min(1).max(20).default(10),
});
export type PublicProjectRankingQuery = z.infer<typeof PublicProjectRankingQueryDto>;

/* ───────────────────────── Saída (respostas) ───────────────────────── */

export interface PublicProjectItem {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  avatarUrl: string | null;
  eventSlug: string;
  eventName: string;
  /** ISO-8601 UTC — base da ordenação "mais recente". */
  createdAt: string;
  /** Média final na escala `maxScore`. `null` enquanto os resultados não forem publicados (ou projeto sem nota). */
  avgGrade: number | null;
  /** Avaliações consideradas na média. `null` enquanto os resultados não forem publicados. */
  evaluationsCount: number | null;
  /** Escala do `avgGrade` (ex.: 10). `null` enquanto os resultados não forem publicados. */
  maxScore: number | null;
}

/** Integrante do grupo — whitelist: NUNCA e-mail, RA ou id de imagem. */
export interface PublicGroupMember {
  id: string;
  name: string;
  avatarUrl: string | null;
  isLeader: boolean;
}

export interface PublicProjectEventRef {
  slug: string;
  name: string;
  avatarUrl: string | null;
}

/**
 * Avaliação exibível. A lista `evaluations[]` é `[]` a menos que os resultados estejam publicados E (o evento ligou
 * `settings.evaluation.feedbackVisibleToPublic` OU o visitante logado é autor do projeto — e-mail verificado igual ao
 * de um integrante). `evaluatorName`/`evaluatorAvatarUrl` seguem `settings.evaluation.anonymous` (`null` quando
 * anônimo, para todos). `finalGrade` está na mesma escala do `maxScore` do projeto.
 */
export interface PublicProjectEvaluation {
  id: string;
  evaluatorName: string | null;
  evaluatorAvatarUrl: string | null;
  status: "completed" | "not_evaluated" | "no_show";
  finalGrade: number | null;
  generalFeedback: string | null;
  submittedAt: string | null;
}

export interface PublicProjectDetails extends PublicProjectItem {
  /** Slug vigente (≠ do pedido quando o acesso veio por um slug antigo → o front faz `replace`). */
  canonicalSlug: string;
  event: PublicProjectEventRef;
  /** Vazio quando o evento escondeu as disciplinas (`display.showDisciplines = false`). */
  disciplines: PublicDisciplineItem[];
  groupMembers: PublicGroupMember[];
  evaluations: PublicProjectEvaluation[];
}

/** Posição do ranking (empate divide a posição: 1, 1, 3). A lista só sai com os resultados publicados. */
export interface PublicProjectRankingItem {
  rank: number;
  id: string;
  slug: string;
  name: string;
  avatarUrl: string | null;
  avgGrade: number | null;
  evaluationsCount: number | null;
  /** Escala do `avgGrade`. */
  maxScore: number | null;
}

export interface PublicProjectRanking {
  /** Evento a que o ranking se refere (o mais recente com resultados publicados); `null` se nenhum. */
  event: { slug: string; name: string } | null;
  items: PublicProjectRankingItem[];
}
