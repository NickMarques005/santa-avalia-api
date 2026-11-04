import { getSocketIO } from "@resources/socket";
import { emitToRooms } from "@resources/socket/utils/emit";
import { liveEventsRoom } from "@resources/socket/handlers/liveEvents.handler";
import type { AcademicEvent } from "@app-types/features/event/event.types";
import type { EventLifecycleSubType } from "@app-types/features/event/event.socket.types";

/**
 * Transições que mudam se o evento aparece (ou deixa de aparecer) no widget global de "ao vivo":
 * começa, termina, é cancelado, despublicado, arquivado/desarquivado ou excluído. `extended`,
 * `rescheduled` e `published` não alteram quem está ao vivo (a publicação imediata já emite `started`).
 */
const LIVE_AFFECTING_SUB_TYPES: ReadonlySet<EventLifecycleSubType> = new Set([
  "started",
  "closed",
  "completed",
  "cancelled",
  "unpublished",
  "archived",
  "unarchived",
  "deleted",
]);

export const affectsLiveEvents = (subType: EventLifecycleSubType) => LIVE_AFFECTING_SUB_TYPES.has(subType);

/**
 * Avisa os membros (cada um na própria sala `live-events_{userId}`) que a lista de eventos em andamento
 * deles mudou. Payload mínimo — o cliente só invalida a query do `GET /events/me/live`.
 * Broadcast-only e best-effort: falha de socket nunca derruba a operação de domínio.
 */
export const emitLiveEventsChanged = (
  event: Pick<AcademicEvent, "id" | "memberIds">,
  subType: EventLifecycleSubType,
) => {
  if (!affectsLiveEvents(subType)) return;
  try {
    const rooms = (event.memberIds ?? []).map((memberId) => liveEventsRoom(String(memberId)));
    emitToRooms(getSocketIO(), rooms, "live-events:changed", { eventId: event.id, subType });
  } catch (err) {
    console.error("Erro ao avisar os membros sobre mudança nos eventos em andamento:", err);
  }
};
