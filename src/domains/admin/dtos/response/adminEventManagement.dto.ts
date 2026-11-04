export interface EvaluationProgressDto {
  completed: number;
  total: number;
}

/** Representação de um evento para o painel de gerenciamento admin */
export interface AdminEventItemResponseDto {
  id: string;
  slug: string;
  name: string;
  status: string;
  periodLabel: string | null;
  startDate?: string | null;
  imageUrl: string | null;
  projectCount: number;
  memberCount: number;
  evaluationProgress?: EvaluationProgressDto;
  alertType: "upcoming_soon" | null;
  isPublished: boolean;
  isArchived: boolean;
  archivedAt?: string | null;
  organizerName?: string;
  organizerEmail?: string;
  createdAt: string;
  updatedAt?: string;
}

/** Meta de paginação retornada nas listagens */
export interface AdminEventPaginationMeta {
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

export interface ListAdminEventsResponseDto {
  events: AdminEventItemResponseDto[];
  meta: AdminEventPaginationMeta;
}

export interface EventManagementStatsDto {
  totalEvents: number;
  activeEvents: number;
  archivedEvents: number;
  inProgressEvents: number;
  draftEvents: number;
}
