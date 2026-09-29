import { Server, Socket } from "socket.io";
import * as formBuilderPresenceStore from "../presence/formBuilderPresence.store";
import {
  FormBuilderPresenceJoinPayload,
  FormBuilderPresenceLeavePayload,
} from "@app-types/features/formBuilder/formBuilderPresence.types";

/**
 * Sem checagem de ownership/permissão aqui — quem chega a montar a tela do
 * Builder pro `formId` já passou pelo REST (`assertFormViewAccess`/
 * `assertSingleFormOwnership`); isso só alimenta uma contagem agregada pro
 * banner do overview, nunca expõe quem está editando qual form.
 */
const broadcastStats = (io: Server) => {
  io.emit("form-builder:stats:update", {
    buildingNowCount: formBuilderPresenceStore.getActiveFormsCount(),
  });
};

export const joinBuilder = (
  io: Server,
  socket: Socket,
  payload: FormBuilderPresenceJoinPayload,
) => {
  try {
    if (!payload?.formId) return;
    const changed = formBuilderPresenceStore.join(payload.formId, socket.id);
    if (changed) broadcastStats(io);
  } catch (err) {
    console.error("Erro ao anunciar presença no Form Builder:", err);
  }
};

export const leaveBuilder = (
  io: Server,
  socket: Socket,
  payload: FormBuilderPresenceLeavePayload,
) => {
  try {
    if (!payload?.formId) return;
    const changed = formBuilderPresenceStore.leave(payload.formId, socket.id);
    if (changed) broadcastStats(io);
  } catch (err) {
    console.error("Erro ao encerrar presença no Form Builder:", err);
  }
};

/** Chamado a partir do handler global de `disconnect` do socket.io/index.ts. */
export const handleFormBuilderPresenceDisconnect = (io: Server, socket: Socket) => {
  const changed = formBuilderPresenceStore.removeSocket(socket.id);
  if (changed) broadcastStats(io);
};
