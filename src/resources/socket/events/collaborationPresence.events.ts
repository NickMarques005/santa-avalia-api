import { Server, Socket } from "socket.io";
import * as CollaborationPresenceHandler from "../handlers/collaborationPresence.handler";
import {
  CollaborationAnnouncePayload,
  CollaborationStopPayload,
} from "@app-types/features/event/eventCollaborationPresence.types";

export const registerCollaborationPresenceEvents = (io: Server, socket: Socket) => {
  socket.on("collab:announce", (payload: CollaborationAnnouncePayload) =>
    CollaborationPresenceHandler.announceEntry(io, socket, payload),
  );
  socket.on("collab:stop", (payload: CollaborationStopPayload) =>
    CollaborationPresenceHandler.stopEntry(io, socket, payload),
  );
};

/** Chamado a partir do handler global de `disconnect` do socket.io/index.ts. */
export const handleCollaborationPresenceDisconnect = (io: Server, socket: Socket) =>
  CollaborationPresenceHandler.handleCollaborationDisconnect(io, socket);
