import { Server, Socket } from "socket.io";
import * as FormBuilderPresenceHandler from "../handlers/formBuilderPresence.handler";
import {
  FormBuilderPresenceJoinPayload,
  FormBuilderPresenceLeavePayload,
  FormPresenceSubscribePayload,
} from "@app-types/features/formBuilder/formBuilderPresence.types";

export const registerFormBuilderPresenceEvents = (io: Server, socket: Socket) => {
  socket.on("form:join", (payload: FormBuilderPresenceJoinPayload) =>
    FormBuilderPresenceHandler.joinBuilder(io, socket, payload),
  );
  socket.on("form:leave", (payload: FormBuilderPresenceLeavePayload) =>
    FormBuilderPresenceHandler.leaveBuilder(io, socket, payload),
  );
  socket.on("form:presence:subscribe", (payload: FormPresenceSubscribePayload) =>
    FormBuilderPresenceHandler.subscribePresence(socket, payload),
  );
  socket.on("form:presence:unsubscribe", (payload: FormPresenceSubscribePayload) =>
    FormBuilderPresenceHandler.unsubscribePresence(socket, payload),
  );
};

/** Chamado a partir do handler global de `disconnect` do socket.io/index.ts. */
export const handleFormBuilderPresenceDisconnect = (io: Server, socket: Socket) =>
  FormBuilderPresenceHandler.handleFormBuilderPresenceDisconnect(io, socket);
