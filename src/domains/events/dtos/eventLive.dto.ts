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
}

export interface EventLiveDashboardStats {
  totalScheduledEvaluations: number;
  completedCount: number;
  /** scheduled + available */
  pendingCount: number;
  /** in_progress + paused */
  inProgressCount: number;
  notEvaluatedCount: number;
  noShowCount: number;
  /** Projetos cujas avaliações (todos os vínculos, todas as sessões) estão 100% concluídas. */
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

  settings: EventLiveSettings;
  permissions: EventLivePermissions;
  dashboard: EventLiveDashboardStats;
  userStats: EventLiveUserStats;

  publishedAt: string | null;
  /** Início/fim REAIS (não os planejados). */
  startedAt: string | null;
  completedAt: string | null;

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
    byStatus: Record<"scheduled" | "available" | "in_progress" | "paused", number>;
    /** Quantos avaliadores distintos ainda têm algo pendente. */
    evaluators: number;
  };
  /** ISO do instante do cálculo — o cliente descarta payload mais antigo que o que já aplicou. */
  at: string;
}
