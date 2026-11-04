import { Types } from "mongoose";
import { NotificationRepository, NotificationListFilter } from "../repositories/notification.repository";
import {
  addNotificationJob,
  NotificationJobData,
} from "@resources/queues/workers/notifications/notification.job";
import { formatNotifications } from "@utils/helpers/format/formatNotification.helper";
import { InviteResolutionStatus, ListNotificationsResult, NotificationType } from "@app-types/features/notification/notification.types";
import { NotFoundError } from "@utils/errors";

// Adiciona um novo Job de notificação (tarefa em segundo plano de forma assincrona no servidor)
const dispatchNotification = async (
  data: NotificationJobData,
): Promise<void> => {
  await addNotificationJob(data);
};

const listForUser = async (
  userId: Types.ObjectId,
  opts: { page?: number; limit?: number; types?: NotificationType[]; isRead?: boolean; eventId?: string },
): Promise<ListNotificationsResult> => {
  const page = Math.max(1, opts.page ?? 1);
  const limit = Math.min(Math.max(1, opts.limit ?? 20), 50);
  const skip = (page - 1) * limit;

  const filter: NotificationListFilter = {};
  if (opts.types?.length) filter.types = opts.types;
  if (opts.eventId) filter.eventId = opts.eventId;
  if (opts.isRead !== undefined) filter.isRead = opts.isRead;

  const [notifications, total, unread] = await Promise.all([
    NotificationRepository.findByUser(userId, skip, limit, filter),
    NotificationRepository.countByUser(userId, filter),
    NotificationRepository.countUnread(userId, opts.eventId),
  ]);

  return {
    notifications: formatNotifications(notifications as any),
    meta: { total, page, limit, totalPages: Math.ceil(total / limit), unread },
  };
};

const getUnreadCount = async (userId: Types.ObjectId, eventId?: string): Promise<number> => {
  return NotificationRepository.countUnread(userId, eventId);
};

/** Uma notificação do próprio usuário — usada pelo link de clique do Web Push (`/notificacoes/abrir/:id`). */
const getById = async (notificationId: string, userId: Types.ObjectId) => {
  const doc = await NotificationRepository.findByIdForUser(notificationId, userId);
  if (!doc) throw new NotFoundError("Notificação não encontrada.");
  const [formatted] = formatNotifications([doc] as any);
  return formatted;
};

const markAsRead = async (notificationId: string, userId: Types.ObjectId) => {
  const updated = await NotificationRepository.markAsRead(
    notificationId,
    userId,
  );
  if (!updated) throw new NotFoundError("Notificação não encontrada.");
  return updated;
};

const markAllAsRead = async (userId: Types.ObjectId, eventId?: string) => {
  return NotificationRepository.markAllAsRead(userId, eventId);
};

const markBatchAsRead = async (ids: string[], userId: Types.ObjectId) => {
  return NotificationRepository.markBatchAsRead(ids, userId);
};

const deleteNotification = async (
  notificationId: string,
  userId: Types.ObjectId,
) => {
  return NotificationRepository.deleteById(notificationId, userId);
};

/** Marca como resolvidas (accepted/rejected/cancelled) todas as notificações
 *  de um convite/solicitação — usado quando ele é respondido ou cancelado,
 *  pra notificação parar de exibir ações que não existem mais. */
const resolveInvitationNotifications = async (
  invitationId: string,
  status: InviteResolutionStatus,
) => {
  return NotificationRepository.resolveInvitationNotifications(invitationId, status);
};

export const NotificationService = {
  dispatchNotification,
  listForUser,
  getUnreadCount,
  getById,
  markAsRead,
  markBatchAsRead,
  markAllAsRead,
  deleteNotification,
  resolveInvitationNotifications,
};
