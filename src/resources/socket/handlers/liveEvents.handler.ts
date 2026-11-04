import { Server, Socket } from "socket.io";
import { resolveUserObjectId } from "@utils/helpers/user/resolveUserObjectId.helper";

export const liveEventsRoom = (userId: string) => `live-events_${userId}`;

/**
 * Sala do widget global de "eventos em andamento". O usuário SEMPRE vem da sessão autenticada do socket
 * (`socket.data.user`) — nunca de um valor enviado pelo cliente (mesma regra de `subscribeNotifications`).
 * A sala só carrega um aviso "refaça o fetch" (`live-events:changed`); os dados continuam vindo por REST,
 * com o gate de membresia do `GET /events/me/live`.
 */
export const subscribeLiveEvents = async (_io: Server, socket: Socket) => {
  try {
    const userId = await resolveUserObjectId(socket.data.user?.uid);
    if (!userId) return;
    socket.join(liveEventsRoom(userId.toString()));
  } catch (err) {
    console.error("Erro ao inscrever socket nos eventos em andamento:", err);
  }
};
