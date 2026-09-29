import { getSocketIO } from "@resources/socket";
import { emitToRoom } from "@resources/socket/utils/emit";
import {
  EventResourceSocketPayload,
  EventResourceSubType,
  EventResourceType,
} from "@app-types/features/event/event.socket.types";

/**
 * Emit puro (sem EventActivity) — reaproveitado por todos os domínios de
 * recurso do evento (disciplina/form/projeto/form-assignment/occurrence,
 * Tarefa 3). Cada call site decide, à parte, se a ação também vira
 * EventActivity.
 */
export const emitResourceSocket = (
  eventId: string,
  resourceType: EventResourceType,
  subType: EventResourceSubType,
  resourceId: string,
  updatedById: string,
  data?: unknown,
) => {
  const payload: EventResourceSocketPayload = {
    kind: "resource",
    subType,
    resourceType,
    resourceId,
    eventId,
    updatedAt: new Date().toISOString(),
    updatedById,
    ...(data !== undefined ? { data } : {}),
  };
  emitToRoom(getSocketIO(), `event:${eventId}`, "event:update", payload);
};
