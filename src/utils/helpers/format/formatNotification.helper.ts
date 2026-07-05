import { NotificationData, NotificationType } from "@app-types/features/notification/notification.types";
import { INotification } from "@app-types/models/notification.model.types";

/**
 * Transforma uma notificação persistida (INotification) no shape de resposta da API (NotificationData).
 */
export const formatNotifications = <
  T extends NotificationType = NotificationType
>(
  notifications: INotification<T>[]
): NotificationData<T>[] => {
  return notifications.map((n) => ({
    id: n._id?.toString() ?? "",
    title: n.title,
    message: n.message,
    read: n.read,
    readAt: n.readAt ? n.readAt.toISOString() : null,
    requiresAction: n.requiresAction ?? false,
    properties: {
      type: n.type,
      content: n.content,
    },
    createdAt: n.createdAt.toISOString(),
    updatedAt: n.updatedAt?.toISOString(),
  }));
};