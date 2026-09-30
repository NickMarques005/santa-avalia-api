import { Server, Socket } from "socket.io";
import * as NotificationHandler from "../handlers/notification.handler";

export const registerNotificationEvents = (io: Server, socket: Socket) => {
  // Sem argumento de userId: a sala é derivada da sessão autenticada do socket.
  socket.on("subscribeNotifications", () =>
    NotificationHandler.subscribeNotifications(io, socket),
  );
  socket.on("markNotificationAsRead", (data) =>
    NotificationHandler.markNotificationAsRead(io, socket, data),
  );
};
