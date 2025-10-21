import { INotification } from "@app-types/models/notification.model.types";
import { Types } from "mongoose";
import { NotificationRepository } from "../repositories/notification.repository";

export const NotificationService = {
  async create<T extends INotification>(notification: T) {
    return NotificationRepository.create(notification);
  },

  async getAllForUser(userId: Types.ObjectId) {
    return NotificationRepository.findByUser(userId);
  },

  async markAllAsRead(userId: Types.ObjectId) {
    return NotificationRepository.markAllAsRead(userId);
  },

  async markAsRead(notificationId: string, userId: Types.ObjectId) {
    return NotificationRepository.markAsRead(notificationId, userId);
  },

  async deleteNotification(notificationId: string, userId: Types.ObjectId) {
    return NotificationRepository.deleteById(notificationId, userId);
  },
};
