import { getSocketIO } from "@resources/socket";
import { emitToRoom } from "@resources/socket/utils/emit";
import {
  EventMainTaskSocketData,
  EventMainTaskSocketPayload,
  EventMainTaskSocketSubType,
} from "@app-types/features/event/event.socket.types";

/**
 * Emit puro (sem EventActivity) pra `kind:"task"` — conquistas do checklist
 * automático de progresso do evento (EventMainTask). Sempre chamado a partir
 * de `checkAndNotifyMainTaskProgress` (eventMainTasks.service.ts), nunca
 * direto dos domínios que disparam a checagem (project/form/etc).
 */
export const emitEventMainTaskSocket = (
  eventId: string,
  subType: EventMainTaskSocketSubType,
  updatedById: string,
  data: EventMainTaskSocketData,
) => {
  const payload: EventMainTaskSocketPayload = {
    kind: "task",
    subType,
    eventId,
    updatedAt: new Date().toISOString(),
    updatedById,
    data,
  };
  emitToRoom(getSocketIO(), `event:${eventId}`, "event:update", payload);
};
