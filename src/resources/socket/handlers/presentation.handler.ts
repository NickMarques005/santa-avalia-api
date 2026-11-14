import { Server, Socket } from "socket.io";
import { loadPresentationForActor } from "@domains/presentations/helpers/presentationAccess.helper";

export const presentationRoom = (presentationId: string) => `presentation:${presentationId}`;

/**
 * Room `presentation:{id}` (cronômetros e mudanças de vez). Mesmo gate do GET da apresentação: participante, criador
 * ou administrador. Quem não passa não entra — e nunca recebe nada da apresentação.
 */
export const subscribePresentation = async (_io: Server, socket: Socket, presentationId: string) => {
  const uid = socket.data.user?.uid;
  if (!uid || !presentationId) return;
  try {
    await loadPresentationForActor(uid, presentationId, "view");
    socket.join(presentationRoom(presentationId));
  } catch {
    // Sem acesso / inexistente: simplesmente não entra na room.
  }
};

export const unsubscribePresentation = (_io: Server, socket: Socket, presentationId: string) => {
  if (!presentationId) return;
  socket.leave(presentationRoom(presentationId));
};
