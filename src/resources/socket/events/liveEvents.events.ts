import { Server, Socket } from "socket.io";
import * as LiveEventsHandler from "../handlers/liveEvents.handler";

export const registerLiveEventsSocketEvents = (io: Server, socket: Socket) => {
  // Sem argumento de userId: a sala é derivada da sessão autenticada do socket.
  socket.on("subscribeLiveEvents", () => LiveEventsHandler.subscribeLiveEvents(io, socket));
};
