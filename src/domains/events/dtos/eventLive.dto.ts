import { EventPeriod, SlotMeta } from "@app-types/features/period/period.types";
import { EventLocation, EventStatus } from "@app-types/features/event/event.structure.types";
import {
  EventCollaborationSettings,
  EventEvaluationSettings,
  EventNotificationSettings,
  EventReportsSettings,
  EventSubmissionSettings,
} from "@app-types/features/event/event.settings.types";
import type { EventLifecycleInfo } from "../services/eventTransition.service";
import type { EventViewDisciplineItem, EventViewProjectItem, EventViewResourceBucket } from "./eventView.dto";

/** Espelha `EventLiveData` do front (`features/events/types/event.live.types.ts`) — o contrato do `GET /events/:id/live`. */

/** Flags já resolvidas para o usuário logado — o front nunca recalcula a partir do mapa de papéis. */
export interface EventLivePermissions {
  isOrganizer: boolean;
  isUserMember: boolean;
  canManageSettings: boolean;
  canManageResources: boolean;
  canGrade: boolean;
  canExportData: boolean;
  canGenerateReports: boolean;
  /** Iniciar antes / encerrar / estender / cancelar — o mesmo `canPublish` que as rotas exigem. */
  canManageLifecycle: boolean;
  /** Vê o andamento de TODOS os avaliadores (alertas do painel): organizador, `canManageEvaluations` ou `canManageResources`. */
  canViewAlerts: boolean;
  /** Vê o resultado consolidado (nota, ranking) do evento — o mesmo `canManageEvaluations` que `GET /events/:id/results` exige. */
  canViewResults: boolean;
  /** Bloquear/desbloquear, marcar não compareceu e abrir a avaliação de terceiros — o `canManageEvaluations` que `assertCanManageEvaluation` exige. */
  canManageEvaluations: boolean;
  /** Duplicar o evento (`POST /:id/duplicate`). */
  canEditEvent: boolean;
  /** Mexe nas sessões no editar evento (o mesmo `canManageSessions` das rotas de sessão). */
  canManageSessions: boolean;
}

export interface EventLiveDashboardStats {
  /** Avaliações previstas: as que existem + 1 por vínculo aguardando (aberto sem ninguém / designado sem avaliador). */
  totalScheduledEvaluations: number;
  /** Vínculos abertos que ninguém pegou ainda — avaliação pendente sem documento. */
  openAwaitingCount: number;
  /** Vínculos designados sem avaliador — pendência de gestão. */
  unassignedAssignmentCount: number;
  /**
   * Vínculos abertos que já têm avaliação mas ainda aceitam gente nova (vagas não encerradas, sem lotar). Não são
   * avaliações pendentes, mas impedem o "todas concluídas": alguém ainda pode começar outra.
   */
  openAcceptingCount: number;
  /** Dos `openAcceptingCount`, os que já podem ser encerrados (≥1 avaliação concluída). */
  openClosableCount: number;
  /** Projetos com alguma avaliação por fazer (não iniciada, atrasada, em andamento ou vínculo aguardando). */
  pendingProjectCount: number;
  completedCount: number;
  /** scheduled + available (ainda dentro do prazo da sessão — as atrasadas ficam em `overdueCount`) */
  pendingCount: number;
  /** Não iniciadas cuja sessão já terminou (`overdue`) — ainda respondíveis até o fim do evento. */
  overdueCount: number;
  /** in_progress */
  inProgressCount: number;
  notEvaluatedCount: number;
  noShowCount: number;
  /** Projetos sem nada pendente e com ao menos uma nota (ausência/não avaliado resolvem, mas não dão nota). */
  evaluatedProjectCount: number;
  evaluatorCount: number;
}

export interface EventLiveUserStats {
  evaluationsCompletedByUser: number;
  projectsEvaluatedByUser: number;
}

export interface EventLiveMember {
  id: string;
  name: string;
  avatar: string | null;
}

/** Uma sessão (EventSession) no formato de "ocorrência" que o live consome: `id` é o id da sessão. */
export interface EventLiveOccurrence {
  id: string;
  eventId: string;
  slotId: string | null;
  startsAt: string;
  endsAt: string;
  timezone?: string;
  status: "scheduled";
  meta: SlotMeta | null;
}

/** Subconjunto de `EventSettings` que importa para o evento em andamento. */
export interface EventLiveSettings {
  evaluation?: EventEvaluationSettings;
  notifications?: EventNotificationSettings;
  submissions?: EventSubmissionSettings;
  collaboration?: EventCollaborationSettings;
  reports?: EventReportsSettings;
}

/** Prévia de disciplinas e projetos da aba Geral — o resto da lista vem das abas/rotas próprias. */
export interface EventLiveResources {
  projects: EventViewResourceBucket<EventViewProjectItem>;
  disciplines: EventViewResourceBucket<EventViewDisciplineItem>;
}

export interface EventLiveResponse {
  id: string;
  name: string;
  slug: string;
  shortDescription: string | null;
  description: string | null;
  status: EventStatus | undefined;
  imageUrl: string | null;
  period: EventPeriod | null;
  location: EventLocation | null;
  effectiveStartAt: string | null;
  effectiveEndAt: string | null;
  extendedEndAt: string | null;

  memberCount: number;
  projectCount: number;
  /** Prévia (organizadores primeiro) — o total é `memberCount`. */
  members: EventLiveMember[];
  /** Snapshot da presença (Redis); o `presence:update` do socket o mantém atualizado. */
  activeNowCount: number;
  onlineMembers: EventLiveMember[];

  /** Sessões não órfãs, por início. Evento sem sessões gera lista vazia. */
  occurrences: EventLiveOccurrence[];

  resources: EventLiveResources;

  settings: EventLiveSettings;
  permissions: EventLivePermissions;
  dashboard: EventLiveDashboardStats;
  userStats: EventLiveUserStats;

  publishedAt: string | null;
  /** Início/fim REAIS (não os planejados). */
  startedAt: string | null;
  completedAt: string | null;
  /** Resultados liberados ao público/participantes (Fase 6); `null` = não publicados. Vem para todos os membros. */
  resultsPublishedAt: string | null;

  /** Estado operacional + ações possíveis + pendências. Só para quem pode gerenciar o ciclo de vida (`null` p/ os demais). */
  lifecycle: EventLifecycleInfo | null;

  createdAt: string;
  updatedAt: string;
}

/**
 * Payload do evento de socket `event:progress` (servidor → room `event:{id}`): snapshot AGREGADO do andamento das
 * avaliações, coalescido (no máx. 1 a cada 2 s por evento) em vez de um eco por autosave. Sempre snapshot — o
 * cliente substitui o que tem. Só agregados: quem tem pendência (`perEvaluator`) fica de fora, a room é aberta a
 * qualquer membro.
 */
export interface EventProgressPayload {
  eventId: string;
  dashboard: EventLiveDashboardStats;
  pendingEvaluations: {
    total: number;
    byStatus: Record<"scheduled" | "available" | "in_progress", number>;
    /** Quantos avaliadores distintos ainda têm algo pendente. */
    evaluators: number;
  };
  /** ISO do instante do cálculo — o cliente descarta payload mais antigo que o que já aplicou. */
  at: string;
}
