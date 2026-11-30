import { getSocketIO } from "@resources/socket";
import { emitToRoom } from "@resources/socket/utils/emit";
import { createKeyedThrottle } from "@utils/throttle/keyedThrottle";
import { EventProgressPayload } from "../dtos/eventLive.dto";
import { loadLiveDashboard } from "./eventLiveDashboard.service";
import { summarizePendingEvaluations } from "./eventLifecycleNotifications.service";

/** Janela de coalescência do `event:progress` por evento. */
export const EVENT_UPDATE_THROTTLE_MS = 2_000;

export const buildEventProgressPayload = async (eventId: string): Promise<EventProgressPayload> => {
  const [dashboard, pending] = await Promise.all([loadLiveDashboard(eventId), summarizePendingEvaluations(eventId)]);
  return {
    eventId,
    dashboard,
    // `perEvaluator` (quem tem pendência) NÃO sai na room do evento.
    pendingEvaluations: { total: pending.total, byStatus: pending.byStatus, evaluators: pending.evaluators },
    at: new Date().toISOString(),
  };
};

export const emitEventProgress = async (eventId: string): Promise<void> => {
  const payload = await buildEventProgressPayload(eventId);
  emitToRoom(getSocketIO(), `event:${eventId}`, "event:progress", payload);
};

const throttle = createKeyedThrottle<string>({
  intervalMs: EVENT_UPDATE_THROTTLE_MS,
  run: emitEventProgress,
  // O progresso é só um aviso: a verdade está no Mongo e o cliente refaz o fetch se perder um.
  onError: (eventId, error) => console.error(`(eventProgress) Falha ao emitir o progresso do evento ${eventId}:`, error),
});

/**
 * Pede um `event:progress` do evento: o primeiro sai na hora e os seguintes dentro de 2 s viram um só no fim da
 * janela. Fire-and-forget — nunca lança, nunca atrasa quem chama (autosave, submit, transições de ciclo de vida).
 */
export const scheduleEventProgress = (eventId: string): void => {
  try {
    throttle.schedule(eventId);
  } catch (error) {
    console.error("(eventProgress) Falha ao agendar o progresso:", error);
  }
};

export const cancelPendingEventProgress = () => throttle.cancelAll();
