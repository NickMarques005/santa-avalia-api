import { Server, Socket } from "socket.io";
import * as EventSocketHandler from "../handlers/event.handler";

export const registerEventSocketEvents = (io: Server, socket: Socket) => {
  socket.on("subscribeEvent", (eventId: string) =>
    EventSocketHandler.subscribeEvent(io, socket, eventId),
  );
  socket.on("unsubscribeEvent", (eventId: string) =>
    EventSocketHandler.unsubscribeEvent(io, socket, eventId),
  );
};

/** Chamado a partir do handler global de `disconnect` do socket.io/index.ts. */
export const handleEventSocketDisconnect = (io: Server, socket: Socket) =>
  EventSocketHandler.handleEventPresenceDisconnect(io, socket);
