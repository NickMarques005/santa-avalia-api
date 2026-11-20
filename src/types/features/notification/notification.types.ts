export type NotificationType =
  | "form"
  | "event"
  | "solicitation"
  | "update"
  | "account"
  | "event_invitation"
  | "event_entry_request"
  | "task"
  | "presentation";

export type FormNotificationAction = "message" | "edit" | "member_invite";

/**
 * Estado de resolução de um convite/solicitação de entrada. "pending" é o
 * estado inicial; os demais são terminais — quando atingidos, a notificação
 * some da lista de ações pendentes (requiresAction vira false) e passa a
 * exibir apenas o status (ex: "Convite Cancelado").
 */
export type InviteResolutionStatus = "pending" | "accepted" | "rejected" | "cancelled";

export type AccountNotificationAction =
  | "account_created"
  | "account_deactivated"
  | "role_changed"
  | "status_changed";

export interface BaseNotificationContent {
  redirectTo?: string;
  metadata?: Record<string, any>;
}

/** Representa um usuário referenciado dentro do conteúdo de uma notificação. */
export interface NotificationAppUser {
  id: string;
  name: string;
  avatarUrl?: string;
}

// FORM
export interface FormNotificationData extends BaseNotificationContent {
  formId: string;
  formTitle?: string;
  action: FormNotificationAction;
  sender?: NotificationAppUser;
  messagePreview?: string;
  invite?: {
    invitedById: string;
    invitedByName: string;
    inviteeEmail: string;
  };
  changedFields?: string[];
}

// EVENT
export interface EventNotificationData extends BaseNotificationContent {
  eventId: string;
  eventName: string;
  eventDate?: string;
  eventLocation?: string;
  /** Usuário que executou a ação que gerou a notificação */
  actor?: NotificationAppUser;
}

// SOLICITATION
export interface SolicitationNotificationData extends BaseNotificationContent {
  solicitationId: string;
  solicitationStatus: "pending" | "approved" | "rejected";
  solicitationType?: string;
  rejectionReason?: string;
}

// UPDATE
export interface UpdateNotificationData extends BaseNotificationContent {
  version: string;
  changelogUrl?: string;
  important?: boolean;
}

// ACCOUNT
export interface AccountNotificationData extends BaseNotificationContent {
  action: AccountNotificationAction;
  previousRole?: string;
  newRole?: string;
  newStatus?: string;
}

// EVENT_INVITATION
export interface EventInvitationNotificationData extends BaseNotificationContent {
  invitationId: string;
  eventId: string;
  eventName: string;
  /** Usuário que originou o convite (organizer no entry_invite; solicitante no entry_request). */
  invitedBy: NotificationAppUser;
  /** pending → aguardando resposta. accepted/rejected/cancelled → resolvido, exibir status. */
  inviteStatus: InviteResolutionStatus;
}

// EVENT_ENTRY_REQUEST — direção inversa de event_invitation: usuário pede
// entrada, organizador(es) precisam agir.
export interface EventEntryRequestNotificationData extends BaseNotificationContent {
  invitationId: string;
  eventId: string;
  eventName: string;
  requestedBy: NotificationAppUser;
  /** pending → aguardando resposta. accepted/rejected/cancelled → resolvido, exibir status. */
  inviteStatus: InviteResolutionStatus;
}

// TASK
export interface TaskNotificationData extends BaseNotificationContent {
  taskId: string;
  taskTitle: string;
  eventId?: string;
  /** assigned = designado à tarefa; due_soon = prazo no dia; overdue = prazo já passou. */
  kind: "assigned" | "due_soon" | "overdue";
  assignedBy?: NotificationAppUser;
}

// PRESENTATION
export interface PresentationNotificationData extends BaseNotificationContent {
  presentationId: string;
  presentationName: string;
  actor?: NotificationAppUser;
}

export type NotificationContentMap = {
  form: FormNotificationData;
  event: EventNotificationData;
  solicitation: SolicitationNotificationData;
  update: UpdateNotificationData;
  account: AccountNotificationData;
  event_invitation: EventInvitationNotificationData;
  event_entry_request: EventEntryRequestNotificationData;
  task: TaskNotificationData;
  presentation: PresentationNotificationData;
};

/**
 * Define quais tipos de notificação requerem ação explícita do usuário.
 * true  → permanece não lida até ação manual (ex: aceitar/recusar convite)
 * false → marcada como lida automaticamente quando entra no viewport
 */
export const NOTIFICATION_REQUIRES_ACTION: Record<NotificationType, boolean> = {
  form: false,
  event: false,
  solicitation: true,
  update: false,
  account: false,
  event_invitation: true,
  event_entry_request: true,
  task: false,
  presentation: false,
};

export interface NotificationProperties<T extends NotificationType = NotificationType> {
  type: T;
  content: NotificationContentMap[T];
}

export interface NotificationData<T extends NotificationType = NotificationType> {
  id: string;
  title: string;
  message?: string;
  read: boolean;
  readAt: string | null;
  requiresAction: boolean;
  /** Aviso do andamento do evento: só no painel do evento (fora da lista e do contador globais). */
  liveOnly?: boolean;
  properties: NotificationProperties<T>;
  /** Gatilho da política (salvo desde a criação; nas antigas, deduzido de type + content). */
  trigger: string;
  /** Aba da lista em que a notificação aparece. */
  group: NotificationGroup;
  /** Imagens do evento/projeto citados, buscadas na hora de listar (sempre atuais). */
  media?: NotificationMedia;
  createdAt: string;
  updatedAt?: string;
}

/** Abas da lista de notificações. */
export const NOTIFICATION_GROUPS = ["events", "evaluations", "requests", "others"] as const;
export type NotificationGroup = (typeof NOTIFICATION_GROUPS)[number];

export interface NotificationMedia {
  eventImageUrl?: string;
  projectImageUrl?: string;
  projectName?: string;
}

export interface ListNotificationsResult {
  notifications: NotificationData[];
  meta: {
    total: number;
    page: number;
    limit: number;
    totalPages: number;
    unread: number;
  };
}
