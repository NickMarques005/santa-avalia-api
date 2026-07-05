import { Server, Socket } from "socket.io";
import * as NotificationHandler from "../handlers/notification.handler";

export const registerNotificationEvents = (io: Server, socket: Socket) => {
  socket.on("subscribeNotifications", (userId) =>
    NotificationHandler.subscribeNotifications(io, socket, userId),
  );
  socket.on("sendNotification", (notificationData) =>
    NotificationHandler.sendNotification(io, socket, notificationData),
  );
  socket.on("markNotificationAsRead", (data) =>
    NotificationHandler.markNotificationAsRead(io, socket, data),
  );
};
