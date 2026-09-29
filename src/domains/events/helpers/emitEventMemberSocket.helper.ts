import { getSocketIO } from "@resources/socket";
import { emitToRoom } from "@resources/socket/utils/emit";
import {
  EventMemberSocketPayload,
  EventMemberSubType,
} from "@app-types/features/event/event.socket.types";

/**
 * Emit puro (sem EventActivity) — reaproveitado por eventMembers.service.ts
 * e event-invitations/services/eventInvitation.service.ts, já que "member"
 * cobre ações dos dois domínios. Cada call site decide, à parte, se a ação
 * também vira EventActivity (nem toda mudança de kind:"member" é um fato
 * de membresia — entry_request/entry_invite criados ainda não mudaram nada).
 */
export const emitEventMemberSocket = (
  eventId: string,
  subType: EventMemberSubType,
  updatedById: string,
  extra?: { memberId?: string; invitationId?: string },
) => {
  const payload: EventMemberSocketPayload = {
    kind: "member",
    subType,
    eventId,
    updatedAt: new Date().toISOString(),
    updatedById,
    ...extra,
  };
  emitToRoom(getSocketIO(), `event:${eventId}`, "event:update", payload);
};
