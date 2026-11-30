import { FilterQuery, Types } from "mongoose";
import { NotificationModel } from "../models/notification.model";
import { INotification, NotificationDocument } from "@domains/notifications/models/notification.model.types";
import { InviteResolutionStatus, NotificationGroup } from "@app-types/features/notification/notification.types";
import { notificationGroupQuery } from "../policy/notificationPolicy";
import { AcademicEventModel } from "@domains/events/models/event.model";
import { ProjectModel } from "@domains/projects/models/project.model";

export interface NotificationListFilter {
  group?: NotificationGroup;
  isRead?: boolean;
  /** Painel do evento: só os avisos DESTE evento (inclui os `liveOnly`). Sem ele, a lista global exclui os `liveOnly`. */
  eventId?: string;
}

/**
 * Lista global = tudo menos os avisos do andamento (`liveOnly`). Painel do evento = os avisos `event` do evento, sem os
 * marcos/fases do checklist (`progressKey`) — exceto o "evento começou", que também usa esse fluxo.
 */
export const buildUserQuery = (userId: Types.ObjectId, filter?: NotificationListFilter): FilterQuery<NotificationDocument> => {
  const query: FilterQuery<NotificationDocument> = { userId };
  if (filter?.isRead !== undefined) query.read = filter.isRead;
  if (filter?.eventId) {
    query.type = "event";
    query["content.eventId"] = filter.eventId;
    query.$or = [{ "content.metadata.progressKey": { $exists: false } }, { "content.metadata.kind": "event_started" }];
    return query;
  }
  query.liveOnly = { $ne: true };
  if (filter?.group) Object.assign(query, notificationGroupQuery(filter.group));
  return query;
};

export const NotificationRepository = {
  async create(notification: Omit<INotification, "createdAt" | "updatedAt">) {
    return NotificationModel.create(notification);
  },

  async findByUser(userId: Types.ObjectId, skip = 0, limit = 20, filter?: NotificationListFilter) {
    return NotificationModel.find(buildUserQuery(userId, filter))
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .lean();
  },

  async countByUser(userId: Types.ObjectId, filter?: NotificationListFilter): Promise<number> {
    return NotificationModel.countDocuments(buildUserQuery(userId, filter));
  },

  async countUnread(userId: Types.ObjectId, eventId?: string): Promise<number> {
    return NotificationModel.countDocuments(buildUserQuery(userId, { isRead: false, eventId }));
  },

  /** Só devolve se a notificação for do usuário (o `userId` no filtro impede leitura de terceiros). */
  async findByIdForUser(notificationId: string, userId: Types.ObjectId) {
    if (!Types.ObjectId.isValid(notificationId)) return null;
    return NotificationModel.findOne({ _id: new Types.ObjectId(notificationId), userId }).lean();
  },

  async markAllAsRead(userId: Types.ObjectId, eventId?: string) {
    return NotificationModel.updateMany(
      buildUserQuery(userId, { isRead: false, eventId }),
      { $set: { read: true, readAt: new Date() } },
    );
  },

  async markAsRead(notificationId: string, userId: Types.ObjectId) {
    return NotificationModel.findOneAndUpdate(
      { _id: notificationId, userId },
      { $set: { read: true, readAt: new Date() } },
      { new: true },
    ).lean();
  },

  async markBatchAsRead(ids: string[], userId: Types.ObjectId) {
    return NotificationModel.updateMany(
      { _id: { $in: ids }, userId, read: false },
      { $set: { read: true, readAt: new Date() } },
    );
  },

  /** Avisos de marco/fase do evento (`content.metadata.progressKey`) ainda não vistos, mais antigos primeiro. */
  async findUnseenEventProgress(userId: Types.ObjectId, since: Date) {
    return NotificationModel.find({
      userId,
      type: "event",
      read: false,
      createdAt: { $gte: since },
      "content.metadata.progressKey": { $exists: true },
    })
      .sort({ createdAt: 1 })
      .limit(100)
      .lean();
  },

  async markEventProgressSeen(userId: Types.ObjectId, eventId: string, progressKeys: string[]) {
    return NotificationModel.updateMany(
      {
        userId,
        type: "event",
        read: false,
        "content.eventId": eventId,
        "content.metadata.progressKey": { $in: progressKeys },
      },
      { $set: { read: true, readAt: new Date() } },
    );
  },

  /** Avisos que viram popup e ainda não foram vistos (catch-up do popup). */
  async findUnseenByTriggers(userId: Types.ObjectId, triggers: string[], since: Date) {
    return NotificationModel.find({
      userId,
      trigger: { $in: triggers },
      read: false,
      createdAt: { $gte: since },
    })
      .sort({ createdAt: 1 })
      .limit(50)
      .lean();
  },

  async deleteById(notificationId: string, userId: Types.ObjectId) {
    return NotificationModel.deleteOne({ _id: notificationId, userId });
  },

  /**
   * Atualiza o inviteStatus de todas as notificações (event_invitation e
   * event_entry_request) atreladas a um convite — cobre tanto o alvo quanto,
   * no caso de entry_request, os demais organizadores que também receberam
   * a notificação e não foram quem respondeu.
   */
  async resolveInvitationNotifications(invitationId: string, status: InviteResolutionStatus) {
    return NotificationModel.updateMany(
      {
        type: { $in: ["event_invitation", "event_entry_request"] },
        "content.invitationId": invitationId,
      },
      { $set: { "content.inviteStatus": status, requiresAction: false } },
    );
  },
};

export const findEventsForWithMedia = (eventIds: string[]) =>
    AcademicEventModel.find({ _id: { $in: eventIds } }).select("image").lean();

export const findProjectsForWithMedia = (projectIds: string[]) =>
    ProjectModel.find({ _id: { $in: projectIds } }).select("name image").lean();
