import { z } from "zod";
import { LiveDisciplineItem } from "./eventLiveEvaluations.dto";

/**
 * Aba "Projetos" do evento em andamento (`GET /events/:id/live/projects[/:projectId]`). Espelha
 * `LiveEventProjectItem`/`LiveEventProjectsPage` do front (`features/events/types/event.live.project.types.ts`).
 * O projeto aqui é uma PROJEÇÃO de leitura: o `Project` + o agregado das avaliações dele + a designação de quem pergunta.
 */

/** Mesma regra do `resolveLiveProjectState` do front — a "Geral" e a "Projetos" nunca divergem. */
export type LiveProjectEvaluationState = "completed" | "in_progress" | "pending" | "open" | "unassigned";

/** "mine" = projetos em que o usuário é avaliador de ao menos 1 vínculo. */
export type LiveProjectScope = "mine" | "all";

export type LiveProjectSort = "nameAsc" | "nameDesc" | "progressDesc" | "progressAsc";

/** Só o que o card mostra do grupo — e-mail e RA dos integrantes não saem daqui. */
export interface LiveProjectGroupMember {
  id: string;
  name: string;
  avatar: string | null;
  isLeader: boolean;
}

export interface LiveProjectItem {
  id: string;
  name: string;
  description: string | null;
  avatarUrl?: string;
  groupMembers: LiveProjectGroupMember[];
  disciplines: LiveDisciplineItem[];
  /** Sessões em que o projeto tem ao menos 1 vínculo designado. */
  sessionIds: string[];
  /** Cada avaliador de cada vínculo form×projeto conta como 1 avaliação. */
  totalEvaluations: number;
  completedEvaluations: number;
  /** null = quem consulta não gerencia nem avalia este projeto: o andamento não é exibido (totais vêm zerados). */
  evaluationState: LiveProjectEvaluationState | null;
  isAssignedToMe: boolean;
  /** Gestão: dá para marcar o projeto inteiro como "não compareceu" (nada respondido e algo ainda pendente). */
  canMarkNoShow: boolean;
}

export interface LiveProjectSummary {
  total: number;
  completed: number;
  inProgress: number;
  pending: number;
  open: number;
  unassigned: number;
}

export interface LiveProjectSessionOption {
  id: string;
  title: string;
}

/** Opções dos filtros de disciplina/sessão, junto da listagem (sem endpoints só para popular dropdowns). */
export interface LiveProjectFacets {
  disciplines: LiveDisciplineItem[];
  sessions: LiveProjectSessionOption[];
}

/**
 * Os ids de sessão/projeto pedidos já com nome — resolvidos no evento inteiro, não no escopo nem no resultado, para o
 * pill do filtro ter rótulo mesmo com a lista vazia. Id que não existe no evento não volta.
 */
export interface LiveFilterTargets {
  sessions: LiveProjectSessionOption[];
  projects: { id: string; name: string }[];
}

/** `?sessionId=a&sessionId=b` (ou um só) → lista; ids da mesma chave somam (OU), chaves diferentes cruzam (E). */
export const liveIdListSchema = z.preprocess(
  (value) => (value === undefined || value === "" ? undefined : [value].flat()),
  z.array(z.string().trim().min(1)).max(50).optional(),
);

export interface LiveProjectsPage {
  items: LiveProjectItem[];
  /** Total já com os filtros (para paginar). */
  total: number;
  /** Resumo e facets descrevem o ESCOPO (Meus/Todos), não os filtros refinados — não "encolhem" ao filtrar. */
  summary: LiveProjectSummary;
  facets: LiveProjectFacets;
  targets: LiveFilterTargets;
}

export const LIVE_PROJECTS_MAX_PAGE_SIZE = 50;

export const LiveProjectsQueryDto = z.object({
  scope: z.enum(["mine", "all"]).default("mine"),
  sort: z.enum(["nameAsc", "nameDesc", "progressDesc", "progressAsc"]).default("nameAsc"),
  search: z.string().trim().max(100).optional(),
  disciplineId: z.string().trim().min(1).optional(),
  sessionId: liveIdListSchema,
  projectId: liveIdListSchema,
  state: z.enum(["completed", "in_progress", "pending", "open", "unassigned"]).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(LIVE_PROJECTS_MAX_PAGE_SIZE).default(12),
});

export type LiveProjectsQuery = z.infer<typeof LiveProjectsQueryDto>;
