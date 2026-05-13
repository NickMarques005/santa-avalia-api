import { Types } from "mongoose";
import { NotificationModel } from "../models/notification.model";
import { INotification } from "@app-types/models/notification.model.types";

export const NotificationRepository = {
  async create(notification: Omit<INotification, "createdAt" | "updatedAt">) {
    return NotificationModel.create(notification);
  },

  async findByUser(userId: Types.ObjectId, skip = 0, limit = 20) {
    return NotificationModel.find({ userId })
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .lean();
  },

  async countByUser(userId: Types.ObjectId): Promise<number> {
    return NotificationModel.countDocuments({ userId });
  },

  async countUnread(userId: Types.ObjectId): Promise<number> {
    return NotificationModel.countDocuments({ userId, new: true });
  },

  async markAllAsRead(userId: Types.ObjectId) {
    return NotificationModel.updateMany(
      { userId, new: true },
      { $set: { new: false } },
    );
  },

  async markAsRead(notificationId: string, userId: Types.ObjectId) {
    return NotificationModel.findOneAndUpdate(
      { _id: notificationId, userId },
      { $set: { new: false } },
      { new: true },
    ).lean();
  },

  async deleteById(notificationId: string, userId: Types.ObjectId) {
    return NotificationModel.deleteOne({ _id: notificationId, userId });
  },
};
