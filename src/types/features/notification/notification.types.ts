export type NotificationType =
  | "chat"
  | "form"
  | "event"
  | "solicitation"
  | "update";

export type FormNotificationAction = "message" | "edit" | "member_invite";

// Conteúdo específico por tipo
export interface BaseNotificationContent {
  redirectTo?: string;
  metadata?: Record<string, any>;
}

// CHAT
export interface ChatNotificationData extends BaseNotificationContent {
  sender: {
    id: string;
    name: string;
    avatarUrl?: string;
  };
  messagePreview?: string;
  conversationId: string;
}

// FORM
export interface FormNotificationData extends BaseNotificationContent {
  formId: string;
  formTitle?: string;
  action: FormNotificationAction;
  sender?: {
    id: string;
    name: string;
    avatarUrl?: string;
  };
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
  eventDate: string;
  eventLocation?: string;
}

// SOLICITATION
export interface SolicitationNotificationData extends BaseNotificationContent {
  solicitationId: string;
  solicitationStatus: "pending" | "approved" | "rejected";
}

// UPDATE
export interface UpdateNotificationData extends BaseNotificationContent {
  version: string;
  changelogUrl?: string;
  important?: boolean;
}

// Mapeia o tipo para o conteúdo correspondente
export type NotificationContentMap = {
  chat: ChatNotificationData;
  form: FormNotificationData;
  event: EventNotificationData;
  solicitation: SolicitationNotificationData;
  update: UpdateNotificationData;
};

export interface NotificationProperties<
  T extends NotificationType = NotificationType
> {
  type: T;
  content: NotificationContentMap[T];
}

/**
 * A notificação formatada para retorno no frontend.
 */
export interface NotificationData<T extends NotificationType = NotificationType> {
  id: string;
  title: string;
  message?: string;
  new: boolean;
  type: T;
  content: NotificationContentMap[T];
  createdAt: string;
  updatedAt?: string;
}