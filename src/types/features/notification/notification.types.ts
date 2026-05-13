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
  invitedById: string;
  invitedByName: string;
  invitedByAvatarUrl?: string;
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

export interface NotificationProperties<T extends NotificationType = NotificationType> {
  type: T;
  content: NotificationContentMap[T];
}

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
