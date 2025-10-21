
import { Types } from "mongoose";
import { NotificationModel } from "../models/notification.model";
import { INotification } from "@app-types/models/notification.model.types";

export const NotificationRepository = {
  async create(notification: INotification) {
    return await NotificationModel.create(notification);
  },

  async findByUser(userId: Types.ObjectId) {
    return await NotificationModel.find({ userId }).sort({ createdAt: -1 }).lean();
  },

  async markAllAsRead(userId: Types.ObjectId) {
    return await NotificationModel.updateMany({ userId, new: true }, { $set: { new: false } });
  },

  async markAsRead(notificationId: string, userId: Types.ObjectId) {
    return await NotificationModel.updateOne(
      { _id: notificationId, userId },
      { $set: { new: false } }
    );
  },

  async deleteById(notificationId: string, userId: Types.ObjectId) {
    return await NotificationModel.deleteOne({ _id: notificationId, userId });
  },
};