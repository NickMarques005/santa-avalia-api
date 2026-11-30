import { z } from "zod";
import { EvaluationStatus } from "@domains/evaluations/models/evaluation.model.types";

/**
 * Página de pós-evento (`GET /events/:id/post-event[/projects]`). Complementa a casca do live (`GET /live`, que já traz
 * evento, permissões, painel e ciclo de vida) com o que só o pós-evento mostra. Espelha
 * `features/events/types/event.postEvent.types.ts` do front.
 */

/**
 * O que o usuário pode ver do resultado:
 * - `full`: gestão (`canManageEvaluations`) — nota e pódio antes e depois da divulgação;
 * - `published`: demais membros depois da divulgação — nota média e pódio;
 * - `hidden`: demais membros antes da divulgação.
 */
export type PostEventResultVisibility = "full" | "published" | "hidden";

export interface PostEventPodiumItem {
  projectId: string;
  projectName: string;
  projectImage: string | null;
  rank: number;
  tied: boolean;
  score: number;
}

export interface PostEventResultSummary {
  visibility: PostEventResultVisibility;
  publishedAt: string | null;
  /** Média das notas dos projetos com nota; `null` sem nenhuma ou com `hidden`. */
  average: number | null;
  maxScore: number;
  rankedCount: number;
  totalProjects: number;
  /** Até 3 projetos (posições 1–3, empates inclusos); vazio com `hidden`. */
  podium: PostEventPodiumItem[];
  /**
   * Quantos projetos com nota caem em cada faixa de `maxScore / SCORE_BUCKETS` (a última inclui a nota máxima);
   * vazio com `hidden` ou sem nenhuma nota. Alimenta o mini gráfico da nota média.
   */
  distribution: number[];
}

export interface PostEventEvaluatorProgress {
  /** id do User, ou `external:<inviteId>` para o avaliador externo. */
  key: string;
  name: string;
  avatarUrl: string | null;
  external: boolean;
  /** Realizadas: enviadas + grupo não compareceu (EVALUATION_DONE_STATUSES). */
  completed: number;
  /** Avaliações não descartadas do avaliador no evento. */
  total: number;
}

export interface PostEventEvaluatorEngagement {
  /** Avaliadores com ao menos 1 avaliação no evento. */
  total: number;
  /** Desses, quantos concluíram ao menos 1. */
  active: number;
  /** Último envio de avaliação no evento (ISO); null se ninguém enviou. */
  lastActivityAt: string | null;
  /** Todos os avaliadores (menor % de conclusão primeiro, depois nome) — a página pagina localmente. */
  evaluators: PostEventEvaluatorProgress[];
}

export interface PostEventParticipationItem {
  evaluationId: string;
  projectId: string;
  projectName: string;
  projectImage: string | null;
  disciplineName: string | null;
  status: EvaluationStatus;
  /** `false` = sem nota possível: form sem pontuação calculada e sem nota final manual, e nenhuma nota gravada. */
  graded: boolean;
  /** Nota que o próprio usuário deu, na escala do formulário; `null` sem nota. */
  grade: number | null;
  maxScore: number;
}

export interface PostEventParticipation {
  total: number;
  /** Realizadas: enviadas + grupo não compareceu (EVALUATION_DONE_STATUSES). */
  completed: number;
  /** Não realizadas (não avaliadas). */
  notCompleted: number;
  items: PostEventParticipationItem[];
}

export interface PostEventOverview {
  /** `null` para quem não vê o andamento de todos os avaliadores. */
  engagement: PostEventEvaluatorEngagement | null;
  result: PostEventResultSummary;
  /** `null` quando o usuário não tem avaliação no evento. */
  participation: PostEventParticipation | null;
}

/** complete = todas as avaliações do projeto realizadas (enviadas ou grupo não compareceu); partial = parte; none = nenhuma. */
export const POST_EVENT_PROJECT_COVERAGES = ["complete", "partial", "none"] as const;
export type PostEventProjectCoverage = (typeof POST_EVENT_PROJECT_COVERAGES)[number];

/** rank = 1º → último (maiores notas primeiro); rankDesc = último → 1º. Sem nota vai sempre pro fim. */
export const POST_EVENT_PROJECT_SORTS = ["rank", "rankDesc", "nameAsc", "nameDesc"] as const;
export type PostEventProjectSort = (typeof POST_EVENT_PROJECT_SORTS)[number];

/** revised = nota mudou após o encerramento; outlier = avaliação fora da curva não descartada; unrated = sem nota. */
export type PostEventProjectFlag = "revised" | "outlier" | "unrated";

export interface PostEventProjectRow {
  projectId: string;
  projectName: string;
  projectImage: string | null;
  /** Realizadas: enviadas + grupo não compareceu (EVALUATION_DONE_STATUSES). */
  completedEvaluations: number;
  totalEvaluations: number;
  coverage: PostEventProjectCoverage;
  /** `null` sem nota ou para quem não vê o resultado consolidado. */
  score: number | null;
  maxScore: number;
  rank: number | null;
  tied: boolean;
  /** Vazio para quem não vê o resultado consolidado. */
  flags: PostEventProjectFlag[];
}

export interface PostEventProjectsPage {
  items: PostEventProjectRow[];
  total: number;
  page: number;
  pageSize: number;
  /** Contagem por cobertura no evento inteiro (não encolhe com busca/filtro). */
  coverageCounts: Record<PostEventProjectCoverage, number>;
  /** false = notas e sinalizações não vêm (só cobertura). */
  canViewResults: boolean;
}

export const POST_EVENT_PROJECTS_MAX_PAGE_SIZE = 50;

export const PostEventProjectsQueryDto = z.object({
  search: z.string().trim().max(100).optional(),
  coverage: z.enum(POST_EVENT_PROJECT_COVERAGES).optional(),
  sort: z.enum(POST_EVENT_PROJECT_SORTS).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(POST_EVENT_PROJECTS_MAX_PAGE_SIZE).default(10),
});

export type PostEventProjectsQuery = z.infer<typeof PostEventProjectsQueryDto>;
