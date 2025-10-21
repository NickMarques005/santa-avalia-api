import { Server as HttpServer } from "http";
import { Server as HttpsServer } from "https";
import { Server as IOServer } from "socket.io";
import { registerChatEvents } from "./events/chat.events";
import { socketAuthMiddleware } from "./middleware/auth";
import { registerNotificationEvents } from "./events/notification.events";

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

    registerChatEvents(getSocketIO(), socket);
    registerNotificationEvents(getSocketIO(), socket);

    socket.on("disconnect", () => {
      const afterDisconnect = getSocketIO().of("/").sockets.size;
      console.log(`(Socket) Usuário desconectado: ${socket.id}`);
      console.log(`(Socket) Total de conexões socket: ${afterDisconnect}`);
    });
  });

  console.log("✅ Socket.IO inicializado com sucesso.");

  return io;
};

export const getSocketIO = (): IOServer => {
  if (!io) throw new Error("❌ (Erro) Socket.IO não foi inicializado.");
  return io;
};