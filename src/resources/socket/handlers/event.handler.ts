import { Server, Socket } from "socket.io";
import { AcademicEventModel } from "@domains/events/models/event.model";
import * as userRepo from "@domains/users/repositories/user.repository";
import * as eventPresenceStore from "../presence/eventPresence.store";
import { EventPresenceUpdatePayload } from "@app-types/features/event/event.presence.types";

const eventRoom = (eventId: string) => `event:${eventId}`;

/**
 * Snapshot completo (não delta) — sempre pra room inteira via `io.to`, não
 * `socket.to`, pra quem acabou de inscrever também receber o estado atual
 * imediatamente, sem precisar de um segundo evento de request/response.
 */
const broadcastPresence = (io: Server, eventId: string) => {
  const snapshot = eventPresenceStore.getPresenceSnapshot(eventId);
  const payload: EventPresenceUpdatePayload = { eventId, ...snapshot };
  io.to(eventRoom(eventId)).emit("presence:update", payload);
};

/**
 * Inscreve o socket na room `event:{id}`. Mesmo gate de visibilidade usado em
 * GET /events/:id (retrieveEventById): só "private" exige associação como
 * membro — "unlisted" só não é listado/buscável, mas quem tem o id entra.
 * Esse mesmo gate cobre a presença: quem não passa por ele nunca entra na
 * room, então nunca vê nome/avatar de quem está no evento.
 */
export const subscribeEvent = async (
  io: Server,
  socket: Socket,
  eventId: string,
) => {
  try {
    const uid = socket.data.user?.uid;
    if (!uid || !eventId) return;

    const event = await AcademicEventModel.findById(eventId)
      .select("memberIds settings")
      .populate({ path: "memberIds", select: "uid" })
      .lean()
      .exec();

    if (!event || (event as any).isDeleted) return;

    const visibility = (event as any).settings?.visibility as
      | string
      | undefined;

    if (visibility === "private") {
      const isMember = ((event as any).memberIds ?? []).some(
        (m: any) => m?.uid === uid,
      );
      if (!isMember) return;
    }

    socket.join(eventRoom(eventId));

    const user = await userRepo.findUserByUid(uid);
    if (user) {
      eventPresenceStore.addPresence(
        eventId,
        { id: String(user._id), name: user.name, avatar: (user as any).avatar ?? null },
        socket.id,
      );
      broadcastPresence(io, eventId);
    }
  } catch (err) {
    console.error("Erro ao inscrever socket na room do evento:", err);
  }
};

/** Desinscreve o socket da room `event:{id}` e atualiza a presença. */
export const unsubscribeEvent = (io: Server, socket: Socket, eventId: string) => {
  try {
    if (!eventId) return;
    socket.leave(eventRoom(eventId));
    const affected = eventPresenceStore.removeSocket(socket.id, eventId);
    if (affected.length > 0) broadcastPresence(io, eventId);
  } catch (err) {
    console.error("Erro ao desinscrever socket da room do evento:", err);
  }
};

/**
 * Cobre fechar aba/perda de rede/crash — casos que não passam por
 * unsubscribeEvent. Um socket pode estar presente em vários eventos (várias
 * abas/páginas); remove de todos e broadcasta só pros que de fato mudaram.
 */
export const handleEventPresenceDisconnect = (io: Server, socket: Socket) => {
  const affected = eventPresenceStore.removeSocket(socket.id);
  for (const eventId of affected) {
    broadcastPresence(io, eventId);
  }
};
