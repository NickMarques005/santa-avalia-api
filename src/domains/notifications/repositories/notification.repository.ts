import { FilterQuery, Types } from "mongoose";
import { NotificationModel } from "../models/notification.model";
import { INotification, NotificationDocument } from "@app-types/models/notification.model.types";
import { NotificationType } from "@app-types/features/notification/notification.types";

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
};
