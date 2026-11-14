import { Types } from "mongoose";
import { NotificationRepository, NotificationListFilter } from "../repositories/notification.repository";
import {
  addNotificationJob,
  NotificationJobData,
} from "@resources/queues/workers/notifications/notification.job";
import { formatNotifications } from "@utils/helpers/format/formatNotification.helper";
import {
  InviteResolutionStatus,
  ListNotificationsResult,
  NotificationData,
  NotificationGroup,
} from "@app-types/features/notification/notification.types";
import { NotFoundError } from "@utils/errors";
import { AcademicEventModel } from "@domains/events/models/event.model";
import { ProjectModel } from "@domains/projects/models/project.model";

const isObjectId = (id: unknown): id is string => typeof id === "string" && Types.ObjectId.isValid(id);

/** Imagem do evento (`content.eventId`) e do projeto (`content.metadata.projectId`) citados — 2 consultas por página. */
const withMedia = async (list: NotificationData[]): Promise<NotificationData[]> => {
  const refs = list.map((n) => {
    const c = n.properties.content as { eventId?: unknown; metadata?: { projectId?: unknown } };
    return { eventId: isObjectId(c.eventId) ? c.eventId : null, projectId: isObjectId(c.metadata?.projectId) ? c.metadata.projectId : null };
  });
  const eventIds = [...new Set(refs.map((r) => r.eventId).filter(isObjectId))];
  const projectIds = [...new Set(refs.map((r) => r.projectId).filter(isObjectId))];
  if (!eventIds.length && !projectIds.length) return list;

  const [events, projects] = await Promise.all([
    eventIds.length ? AcademicEventModel.find({ _id: { $in: eventIds } }).select("image").lean() : [],
    projectIds.length ? ProjectModel.find({ _id: { $in: projectIds } }).select("name image").lean() : [],
  ]);
  const eventImage = new Map(events.map((e: any) => [String(e._id), e.image?.url as string | undefined]));
  const project = new Map(projects.map((p: any) => [String(p._id), { name: p.name as string, url: p.image?.url as string | undefined }]));

  return list.map((n, i) => {
    const { eventId, projectId } = refs[i];
    const eventImageUrl = eventId ? eventImage.get(eventId) : undefined;
    const proj = projectId ? project.get(projectId) : undefined;
    if (!eventImageUrl && !proj) return n;
    return { ...n, media: { eventImageUrl, projectImageUrl: proj?.url, projectName: proj?.name } };
  });
};

// Adiciona um novo Job de notificação (tarefa em segundo plano de forma assincrona no servidor)
const dispatchNotification = async (
  data: NotificationJobData,
): Promise<void> => {
  await addNotificationJob(data);
};

const listForUser = async (
  userId: Types.ObjectId,
  opts: { page?: number; limit?: number; group?: NotificationGroup; isRead?: boolean; eventId?: string },
): Promise<ListNotificationsResult> => {
  const page = Math.max(1, opts.page ?? 1);
  const limit = Math.min(Math.max(1, opts.limit ?? 20), 50);
  const skip = (page - 1) * limit;

  const filter: NotificationListFilter = {};
  if (opts.group) filter.group = opts.group;
  if (opts.eventId) filter.eventId = opts.eventId;
  if (opts.isRead !== undefined) filter.isRead = opts.isRead;

  const [notifications, total, unread] = await Promise.all([
    NotificationRepository.findByUser(userId, skip, limit, filter),
    NotificationRepository.countByUser(userId, filter),
    NotificationRepository.countUnread(userId, opts.eventId),
  ]);

  return {
    notifications: await withMedia(formatNotifications(notifications as any)),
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
  const [formatted] = await withMedia(formatNotifications([doc] as any));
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
  withMedia,
  listForUser,
  getUnreadCount,
  getById,
  markAsRead,
  markBatchAsRead,
  markAllAsRead,
  deleteNotification,
  resolveInvitationNotifications,
};
