import { Server as HttpServer } from "http";
import { Server as HttpsServer } from "https";
import { Server as IOServer } from "socket.io";
import { createAdapter } from "@socket.io/redis-adapter";
import type Redis from "ioredis";
import { ENV } from "@config/environment";
import { getRedisDatabase } from "@resources/database/redis/redis.connection";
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
import { registerPresentationSocketEvents } from "./events/presentation.events";
import { registerLiveEventsSocketEvents } from "./events/liveEvents.events";

let io: IOServer | undefined;
let adapterClients: Redis[] = [];

/**
 * Adapter Redis (pub/sub): sem ele, um `io.to(room).emit` só alcança os sockets DESTA instância — o worker do
 * ciclo de vida que roda numa instância não avisaria os usuários conectados em outra. Usa 2 conexões
 * dedicadas (publicar/assinar) duplicadas da principal. Falha de configuração NÃO derruba o servidor: cai no
 * adapter em memória (comportamento anterior, correto para uma instância só).
 */
const attachRedisAdapter = (server: IOServer) => {
  if (!ENV.SOCKET_REDIS_ADAPTER) {
    console.log("⏸️  (Socket) SOCKET_REDIS_ADAPTER=false — usando o adapter em memória.");
    return;
  }
  try {
    const pub = getRedisDatabase().duplicate({ connectionName: `socketio-pub:${process.pid}` });
    const sub = pub.duplicate({ connectionName: `socketio-sub:${process.pid}` });
    [pub, sub].forEach((client) =>
      client.on("error", (err) => console.error("❌ (Socket) Erro no Redis do adapter:", err.message)),
    );
    server.adapter(createAdapter(pub, sub));
    adapterClients = [pub, sub];
    console.log("✅ (Socket) Adapter Redis ativo — eventos chegam a todas as instâncias.");
  } catch (err) {
    console.error("❌ (Socket) Não foi possível ativar o adapter Redis; seguindo com o adapter em memória:", err);
  }
};

/** Fecha as conexões do adapter (shutdown). */
export const closeSocketAdapterClients = async () => {
  const clients = adapterClients;
  adapterClients = [];
  await Promise.allSettled(clients.map((client) => client.quit()));
};

export const initializeSocket = (server: HttpServer | HttpsServer) => {
  io = new IOServer(server, {
    cors: {
      origin: process.env.FRONTEND_BASE_URL,
      credentials: true, // Necessário para permitir cookies
    },
  });

  attachRedisAdapter(io);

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
    registerPresentationSocketEvents(getSocketIO(), socket);
    registerLiveEventsSocketEvents(getSocketIO(), socket);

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