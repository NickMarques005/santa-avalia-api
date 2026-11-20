import { Server, Socket } from "socket.io";
import * as userRepo from "@domains/users/repositories/user.repository";
import { filterPresenceVisibleFormIds } from "@domains/forms/services/form.services";
import * as formBuilderPresenceStore from "../presence/formBuilderPresence.store";
import {
  FormBuilderPresenceJoinPayload,
  FormBuilderPresenceLeavePayload,
  FormPresenceSubscribePayload,
  FormPresenceUpdatePayload,
} from "@app-types/features/formBuilder/formBuilderPresence.types";

/** Room de quem assinou a presença de um form (listas, pill, toast). */
const presenceRoom = (formId: string) => `form-presence:${formId}`;

const broadcastStats = (io: Server) => {
  io.emit("form-builder:stats:update", {
    buildingNowCount: formBuilderPresenceStore.getActiveFormsCount(),
  });
};

const broadcastPresence = (io: Server, formId: string) => {
  const payload: FormPresenceUpdatePayload = { formId, actors: formBuilderPresenceStore.getActors(formId) };
  io.to(presenceRoom(formId)).emit("form:presence", payload);
};

/** Avisa o banner (se mudou o nº de forms) e quem assina cada form afetado. */
const broadcastChanges = (io: Server, formIds: string[], countBefore: number) => {
  if (formBuilderPresenceStore.getActiveFormsCount() !== countBefore) broadcastStats(io);
  formIds.forEach((formId) => broadcastPresence(io, formId));
};

/**
 * Sem checagem de permissão no join: quem monta o Builder pro `formId` já passou pelo REST
 * (`assertFormViewAccess`/`assertCanEditForm`). Quem pode VER a presença é checado na assinatura.
 */
export const joinBuilder = async (io: Server, socket: Socket, payload: FormBuilderPresenceJoinPayload) => {
  try {
    const uid = socket.data.user?.uid;
    if (!uid || !payload?.formId) return;
    const user = await userRepo.findUserByUid(uid);
    if (!user) return;

    const countBefore = formBuilderPresenceStore.getActiveFormsCount();
    formBuilderPresenceStore.join(payload.formId, socket.id, {
      actor: { id: String(user._id), name: user.name, avatar: user.avatar || null },
      visible: payload.showPresence !== false,
    });
    broadcastChanges(io, [payload.formId], countBefore);
  } catch (err) {
    console.error("Erro ao anunciar presença no Form Builder:", err);
  }
};

export const leaveBuilder = (io: Server, socket: Socket, payload: FormBuilderPresenceLeavePayload) => {
  try {
    if (!payload?.formId) return;
    const countBefore = formBuilderPresenceStore.getActiveFormsCount();
    if (formBuilderPresenceStore.leave(payload.formId, socket.id)) {
      broadcastChanges(io, [payload.formId], countBefore);
    }
  } catch (err) {
    console.error("Erro ao encerrar presença no Form Builder:", err);
  }
};

/** Entra nas rooms de presença só dos forms que o usuário pode ver (mesma regra do GET /forms/presence). */
export const subscribePresence = async (socket: Socket, payload: FormPresenceSubscribePayload) => {
  try {
    const uid = socket.data.user?.uid;
    if (!uid || !Array.isArray(payload?.formIds)) return;
    const visible = await filterPresenceVisibleFormIds(uid, payload.formIds.map(String));
    if (visible.length) await socket.join(visible.map(presenceRoom));
  } catch (err) {
    console.error("Erro ao assinar presença de formulários:", err);
  }
};

export const unsubscribePresence = async (socket: Socket, payload: FormPresenceSubscribePayload) => {
  if (!Array.isArray(payload?.formIds)) return;
  await Promise.all(payload.formIds.slice(0, 100).map((id) => socket.leave(presenceRoom(String(id)))));
};

/** Chamado a partir do handler global de `disconnect` do socket.io/index.ts. */
export const handleFormBuilderPresenceDisconnect = (io: Server, socket: Socket) => {
  const countBefore = formBuilderPresenceStore.getActiveFormsCount();
  const forms = formBuilderPresenceStore.removeSocket(socket.id);
  if (forms.length) broadcastChanges(io, forms, countBefore);
};
