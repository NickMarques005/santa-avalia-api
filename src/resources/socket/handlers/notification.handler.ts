import { Types } from "mongoose";
import { NotificationService } from "@domains/notifications/services/notification.service";
import { Server, Socket } from "socket.io";

export const subscribeNotifications = (
  io: Server,
  socket: Socket,
  userId: string,
) => {
  socket.join(`notifications_${userId}`);
};

export const sendNotification = async (
  io: Server,
  socket: Socket,
  notificationData: {
    userId: string;
    title: string;
    message?: string;
    type: string;
    content: any;
  },
) => {
  try {
    await NotificationService.dispatchNotification({
      userId: notificationData.userId,
      title: notificationData.title,
      message: notificationData.message,
      type: notificationData.type as any,
      content: notificationData.content,
    });
  } catch (err) {
    console.error("Erro ao despachar notificação via socket:", err);
  }
};

export const markNotificationAsRead = async (
  io: Server,
  socket: Socket,
  { notificationId, userId }: { notificationId: string; userId: string },
) => {
  try {
    await NotificationService.markAsRead(
      notificationId,
      new Types.ObjectId(userId),
    );
    socket.emit("notificationRead", { notificationId });
  } catch (err) {
    console.error("Erro ao marcar notificação como lida:", err);
  }
};
