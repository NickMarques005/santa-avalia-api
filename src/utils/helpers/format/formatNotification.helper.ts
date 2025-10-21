import { NotificationData, NotificationType } from "@app-types/features/notification/notification.types";
import { INotification } from "@app-types/models/notification.model.types";

/**
 * Transforma uma notificação persistida (INotification) em uma notificação formatada (NotificationData),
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
    new: n.new,
    type: n.type,
    content: n.content,
    createdAt: n.createdAt.toISOString(),
    updatedAt: n.updatedAt?.toISOString(),
  }));
};