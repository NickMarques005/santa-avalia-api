import { Job } from "bullmq";
import { Types } from "mongoose";
import { NotificationModel } from "@domains/notifications/models/notification.model";
import { formatNotifications } from "@utils/helpers/format/formatNotification.helper";
import { getSocketIO } from "@resources/socket";
import { NotificationJobData } from "./notification.job";

export const notificationProcessor = async (job: Job<NotificationJobData>) => {
  const { userId, title, message, type, content } = job.data;

  const notification = await NotificationModel.create({
    userId: new Types.ObjectId(userId),
    title,
    message,
    type,
    content,
    new: true,
  });

  try {
    const io = getSocketIO();
    const [formatted] = formatNotifications([notification.toObject()]);
    io.to(`notifications_${userId}`).emit("receiveNotification", formatted);
  } catch {
    // Socket not initialized or user offline — notification persisted, delivery skipped
  }
};
