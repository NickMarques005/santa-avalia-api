import { Types } from "mongoose";
import { NotificationRepository } from "../repositories/notification.repository";
import {
  addNotificationJob,
  NotificationJobData,
} from "@resources/queues/workers/notifications/notification.job";
import { formatNotifications } from "@utils/helpers/format/formatNotification.helper";
import { ListNotificationsResult } from "@app-types/features/notification/notification.types";
import { NotFoundError } from "@utils/errors";

// Adiciona um novo Job de notificação (tarefa em segundo plano de forma assincrona no servidor)
const dispatchNotification = async (
  data: NotificationJobData,
): Promise<void> => {
  await addNotificationJob(data);
};

const listForUser = async (
  userId: Types.ObjectId,
  opts: { page?: number; limit?: number },
): Promise<ListNotificationsResult> => {
  const page = Math.max(1, opts.page ?? 1);
  const limit = Math.min(Math.max(1, opts.limit ?? 20), 50);
  const skip = (page - 1) * limit;

  const [notifications, total, unread] = await Promise.all([
    NotificationRepository.findByUser(userId, skip, limit),
    NotificationRepository.countByUser(userId),
    NotificationRepository.countUnread(userId),
  ]);

  return {
    notifications: formatNotifications(notifications as any),
    meta: { total, page, limit, totalPages: Math.ceil(total / limit), unread },
  };
};

const markAsRead = async (notificationId: string, userId: Types.ObjectId) => {
  const updated = await NotificationRepository.markAsRead(
    notificationId,
    userId,
  );
  if (!updated) throw new NotFoundError("Notificação não encontrada.");
  return updated;
};

const markAllAsRead = async (userId: Types.ObjectId) => {
  return NotificationRepository.markAllAsRead(userId);
};

const deleteNotification = async (
  notificationId: string,
  userId: Types.ObjectId,
) => {
  return NotificationRepository.deleteById(notificationId, userId);
};

export const NotificationService = {
  dispatchNotification,
  listForUser,
  markAsRead,
  markAllAsRead,
  deleteNotification,
};
