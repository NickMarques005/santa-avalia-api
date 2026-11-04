import { getSocketIO } from "@resources/socket";
import { emitToRoom } from "@resources/socket/utils/emit";
import { emitLiveEventsChanged } from "./emitLiveEventsChanged.helper";
import type { AcademicEvent } from "@app-types/features/event/event.types";
import type {
  EventLifecycleSocketPayload,
  EventLifecycleSubType,
  EventPublishSchedule,
} from "@app-types/features/event/event.socket.types";

/**
 * Emite `event:update` `kind:"lifecycle"` na room do evento. Ponto único do contrato de payload —
 * usado pelas ações do usuário (publicar/arquivar/…) e pelo agendador (`started`/`completed`),
 * sempre broadcast-only: REST/worker é quem escreve, o socket só avisa.
 * Falha de socket nunca pode derrubar a operação de domínio — quem chama trata o erro.
 */
export const emitEventLifecycleSocket = (
  event: AcademicEvent,
  subType: EventLifecycleSubType,
  updatedById: string,
  extra?: { schedule?: EventPublishSchedule },
) => {
  const payload: EventLifecycleSocketPayload = {
    kind: "lifecycle",
    subType,
    eventId: event.id,
    updatedAt: event.updatedAt ?? new Date().toISOString(),
    updatedById,
    ...(subType === "deleted" ? {} : { event }),
    ...(extra?.schedule ? { schedule: extra.schedule } : {}),
  };
  emitToRoom(getSocketIO(), `event:${event.id}`, "event:update", payload);
  // O widget global de "ao vivo" não está na room do evento: avisa cada membro na própria sala.
  emitLiveEventsChanged(event, subType);
};
