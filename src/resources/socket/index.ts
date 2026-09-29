import { Server as HttpServer } from "http";
import { Server as HttpsServer } from "https";
import { Server as IOServer } from "socket.io";
import { socketAuthMiddleware } from "./middleware/auth";
import { registerNotificationEvents } from "./events/notification.events";
import { registerEventSocketEvents, handleEventSocketDisconnect } from "./events/event.events";
import {
  registerCollaborationPresenceEvents,
  handleCollaborationPresenceDisconnect,
} from "./events/collaborationPresence.events";
import {
  registerFormBuilderPresenceEvents,
  handleFormBuilderPresenceDisconnect,
} from "./events/formBuilderPresence.events";
import { registerReportSocketEvents } from "./events/report.events";

let io: IOServer | undefined;

export const initializeSocket = (server: HttpServer | HttpsServer) => {
  io = new IOServer(server, {
    cors: {
      origin: process.env.FRONTEND_BASE_URL,
      credentials: true, // Necessário para permitir cookies
    },
  });

  io.use(socketAuthMiddleware);

  io.on("connection", (socket) => {
    console.log(`(Socket) Usuário conectado: ${socket.id}`);

    // Mostra total de sockets conectados
    const connectedSockets = getSocketIO().of("/").sockets.size;
    console.log(`(Socket) Total de conexões socket: ${connectedSockets}`);

    registerNotificationEvents(getSocketIO(), socket);
    registerEventSocketEvents(getSocketIO(), socket);
    registerCollaborationPresenceEvents(getSocketIO(), socket);
    registerFormBuilderPresenceEvents(getSocketIO(), socket);
    registerReportSocketEvents(getSocketIO(), socket);

    socket.on("disconnect", () => {
      const afterDisconnect = getSocketIO().of("/").sockets.size;
      console.log(`(Socket) Usuário desconectado: ${socket.id}`);
      console.log(`(Socket) Total de conexões socket: ${afterDisconnect}`);

      handleEventSocketDisconnect(getSocketIO(), socket);
      handleCollaborationPresenceDisconnect(getSocketIO(), socket);
      handleFormBuilderPresenceDisconnect(getSocketIO(), socket);
    });
  });

  console.log("✅ Socket.IO inicializado com sucesso.");

  return io;
};

export const getSocketIO = (): IOServer => {
  if (!io) throw new Error("❌ (Erro) Socket.IO não foi inicializado.");
  return io;
};