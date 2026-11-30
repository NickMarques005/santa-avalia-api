import { Server, Socket } from "socket.io";
import * as userRepo from "@domains/users/repositories/user.repository";
import * as collaborationPresenceStore from "../presence/collaborationPresence.store";
import { waitForEventSubscription } from "./event.handler";
import {
  CollaborationPresencePayload,
  CollaborationAnnouncePayload,
  CollaborationStopPayload,
} from "@app-types/features/event/eventCollaborationPresence.types";

const eventRoom = (eventId: string) => `event:${eventId}`;

const broadcast = (io: Server, eventId: string, domain: string) => {
  const entries = collaborationPresenceStore.getSnapshot(eventId, domain);
  const payload: CollaborationPresencePayload = { eventId, domain, entries };
  io.to(eventRoom(eventId)).emit("collab:presence", payload);
};

/**
 * Sem checagem de permissão/membership própria — só reaproveita o gate já
 * aplicado em subscribeEvent (event.handler.ts): o socket só está na room
 * `event:{id}` se já passou por ele, então quem consegue anunciar pra esse
 * eventId já está autorizado a ver quem está mexendo em quê nele.
 */
export const announceEntry = async (io: Server, socket: Socket, payload: CollaborationAnnouncePayload) => {
  try {
    const uid = socket.data.user?.uid;
    if (!uid || !payload?.eventId || !payload?.domain || !payload?.objectId || !payload?.targetType) return;
    // O anúncio da página costuma chegar enquanto o subscribeEvent ainda consulta o banco
    await waitForEventSubscription(socket, payload.eventId);
    if (!socket.rooms.has(eventRoom(payload.eventId))) return;

    const user = await userRepo.findUserByUid(uid);
    if (!user) return;

    collaborationPresenceStore.startEntry(
      payload.eventId,
      payload.domain,
      {
        actor: { id: String(user._id), name: user.name, avatar: (user as any).avatar ?? null },
        domain: payload.domain,
        targetType: payload.targetType,
        objectId: payload.objectId,
        field: payload.field,
      },
      socket.id,
    );
    broadcast(io, payload.eventId, payload.domain);
  } catch (err) {
    console.error("Erro ao anunciar presença de colaboração:", err);
  }
};

export const stopEntry = (io: Server, socket: Socket, payload: CollaborationStopPayload) => {
  try {
    if (!payload?.eventId || !payload?.domain || !payload?.objectId) return;
    const changed = collaborationPresenceStore.stopEntry(
      payload.eventId,
      payload.domain,
      payload.objectId,
      socket.id,
    );
    if (changed) broadcast(io, payload.eventId, payload.domain);
  } catch (err) {
    console.error("Erro ao encerrar presença de colaboração:", err);
  }
};

/** Cobre fechar aba/perda de rede/crash — não deixa indicador "fantasma" preso. */
export const handleCollaborationDisconnect = (io: Server, socket: Socket) => {
  const affected = collaborationPresenceStore.removeSocket(socket.id);
  for (const { eventId, domain } of affected) {
    broadcast(io, eventId, domain);
  }
};
