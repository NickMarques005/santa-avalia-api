import { EventMemberAvatarResponse } from "./event.common.dto";

/** Retornado por GET /events/available e GET /events (scope "all"/"pending"/"not-involved") */
export interface AppEventItemResponse {
  id: string;
  name: string;
  slug: string;
  status: string;
  isPublished: boolean;
  imageUrl?: string | null;
  startDate?: string | null;
  endDate?: string | null;
  locationName?: string | null;
  projectCount: number;
  memberCount: number;
  memberAvatars?: EventMemberAvatarResponse[];
  updatedAt?: string;
  // Identidade do usuário em relação ao evento
  isUserOrganizer?: boolean;
  isEventMember?: boolean;
  // Permissões granulares (derivadas do papel do usuário no evento)
  canEditEvent?: boolean;
  canManageMembers?: boolean;
  canPublish?: boolean;
  canManageSettings?: boolean;
  canExportData?: boolean;
  // Inscrição
  allowsDirectJoin?: boolean;
  isOpenForRegistration?: boolean;
  // Arquivamento (RDN — desarquivar via aba "Arquivados" em Meus Eventos)
  isArchived?: boolean;
  archivedAt?: string | null;
  // Salvar evento (RDN — Salvar Evento)
  isSaved?: boolean;
}

/** Retornado por GET /events/me */
export interface MyEventItemResponse extends AppEventItemResponse {
  alertType?: "upcoming_soon" | null;
  /** Avaliações do evento: concluídas / não descartadas. Ausente quando o evento não tem avaliações. */
  evaluationProgress?: { completed: number; total: number };
}


/** Retornado por GET /events/me/live — item enxuto do widget global de "eventos em andamento" */
export interface LiveEventCompactResponse {
  id: string;
  slug: string;
  name: string;
  status: "in_progress";
  description?: string | null;
  imageUrl?: string | null;
  /** fim vigente do evento (ISO, considera a prorrogação); null se o evento não tem fim definido */
  endsAt?: string | null;
  memberCount: number;
  /** quantos membros estão online no evento agora (presença); ausente se a presença falhou */
  activeCount?: number;
}
