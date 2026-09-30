import { FilterQuery, Types } from "mongoose";
import { NotificationModel } from "../models/notification.model";
import { INotification, NotificationDocument } from "@app-types/models/notification.model.types";
import { InviteResolutionStatus, NotificationType } from "@app-types/features/notification/notification.types";

export interface NotificationListFilter {
  types?: NotificationType[];
  isRead?: boolean;
}

export const NotificationRepository = {
  async create(notification: Omit<INotification, "createdAt" | "updatedAt">) {
    return NotificationModel.create(notification);
  },

  async findByUser(userId: Types.ObjectId, skip = 0, limit = 20, filter?: NotificationListFilter) {
    const query: FilterQuery<NotificationDocument> = { userId };
    if (filter?.types?.length) query.type = { $in: filter.types };
    if (filter?.isRead !== undefined) query.read = filter.isRead;
    return NotificationModel.find(query)
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .lean();
  },

  async countByUser(userId: Types.ObjectId, filter?: NotificationListFilter): Promise<number> {
    const query: FilterQuery<NotificationDocument> = { userId };
    if (filter?.types?.length) query.type = { $in: filter.types };
    if (filter?.isRead !== undefined) query.read = filter.isRead;
    return NotificationModel.countDocuments(query);
  },

  async countUnread(userId: Types.ObjectId): Promise<number> {
    return NotificationModel.countDocuments({ userId, read: false });
  },

  /** Só devolve se a notificação for do usuário (o `userId` no filtro impede leitura de terceiros). */
  async findByIdForUser(notificationId: string, userId: Types.ObjectId) {
    if (!Types.ObjectId.isValid(notificationId)) return null;
    return NotificationModel.findOne({ _id: new Types.ObjectId(notificationId), userId }).lean();
  },

  async markAllAsRead(userId: Types.ObjectId) {
    return NotificationModel.updateMany(
      { userId, read: false },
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
