export type NotificationType =
  | "chat"
  | "form"
  | "event"
  | "solicitation"
  | "update"
  | "account"
  | "event_invitation";

export type FormNotificationAction = "message" | "edit" | "member_invite";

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

// CHAT
export interface ChatNotificationData extends BaseNotificationContent {
  sender: NotificationAppUser;
  messagePreview?: string;
  conversationId: string;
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
}

export type NotificationContentMap = {
  chat: ChatNotificationData;
  form: FormNotificationData;
  event: EventNotificationData;
  solicitation: SolicitationNotificationData;
  update: UpdateNotificationData;
  account: AccountNotificationData;
  event_invitation: EventInvitationNotificationData;
};

/**
 * Define quais tipos de notificação requerem ação explícita do usuário.
 * true  → permanece não lida até ação manual (ex: aceitar/recusar convite)
 * false → marcada como lida automaticamente quando entra no viewport
 */
export const NOTIFICATION_REQUIRES_ACTION: Record<NotificationType, boolean> = {
  chat: false,
  form: false,
  event: false,
  solicitation: true,
  update: false,
  account: false,
  event_invitation: true,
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
  properties: NotificationProperties<T>;
  createdAt: string;
  updatedAt?: string;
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
