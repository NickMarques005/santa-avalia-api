import { NotificationService } from "@domains/notifications/services/notification.service";
import { formatNotifications } from "@utils/helpers/format/formatNotification.helper";
import { Server, Socket } from "socket.io";


export const subscribeNotifications = (
  io: Server,
  socket: Socket,
  userId: string
) => {
  socket.join(`notifications_${userId}`);
  console.log(`Usuário ${userId} inscrito para notificações`);
};

export const sendNotification = async (
  io: Server,
  socket: Socket,
  notificationData: any
) => {
  try {
    // Cria notificação no banco (service)
    const createdNotification = await NotificationService.create(
      notificationData
    );

    // Formata se precisar
    const formatted = await formatNotifications([createdNotification]);

    // Envia para o usuário específico
    io.to(`notifications_${notificationData.userId}`).emit(
      "receiveNotification",
      formatted[0]
    );
  } catch (err) {
    console.error("Erro ao enviar notificação: ", err);
  }
};

export const markNotificationAsRead = async (
  io: Server,
  socket: Socket,
  { notificationId, userId }: any
) => {
  try {
    await NotificationService.markAsRead(notificationId, userId);
    // Emitir evento confirmando alteração
    socket.emit("notificationRead", { notificationId });
  } catch (err) {
    console.error("Erro ao marcar notificação como lida:", err);
  }
};
