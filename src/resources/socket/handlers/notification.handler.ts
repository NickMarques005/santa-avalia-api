import { NotificationService } from "@domains/notifications/services/notification.service";
import { resolveUserObjectId } from "@utils/helpers/user/resolveUserObjectId.helper";
import { Server, Socket } from "socket.io";

/**
 * O usuário SEMPRE vem da sessão autenticada do socket (`socket.data.user`,
 * preenchido pelo `socketAuthMiddleware`) — nunca de um valor enviado pelo
 * cliente. Antes, `subscribeNotifications` aceitava um `userId` do payload:
 * qualquer socket autenticado podia entrar na sala de outro usuário (e ler
 * suas notificações em tempo real) ou marcar as dele como lidas.
 */
const resolveSocketUserId = (socket: Socket) => resolveUserObjectId(socket.data.user?.uid);

export const subscribeNotifications = async (_io: Server, socket: Socket) => {
  try {
    const userId = await resolveSocketUserId(socket);
    if (!userId) return;
    socket.join(`notifications_${userId.toString()}`);
  } catch (err) {
    console.error("Erro ao inscrever socket nas notificações:", err);
  }
};

// `sendNotification` (cliente disparando notificação para qualquer userId) foi
// removido: notificações são criadas só pelo servidor (NotificationService/notify).

export const markNotificationAsRead = async (
  _io: Server,
  socket: Socket,
  { notificationId }: { notificationId: string },
) => {
  try {
    const userId = await resolveSocketUserId(socket);
    if (!userId) return;
    await NotificationService.markAsRead(notificationId, userId);
    socket.emit("notificationRead", { notificationId });
  } catch (err) {
    console.error("Erro ao marcar notificação como lida:", err);
  }
};
