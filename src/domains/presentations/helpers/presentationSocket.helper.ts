import { getSocketIO } from "@resources/socket";
import { emitToRoom } from "@resources/socket/utils/emit";
import { presentationRoom } from "@resources/socket/handlers/presentation.handler";
import type { EvaluationTimerView } from "@domains/evaluations/utils/evaluationTimer.helper";

// Socket já é "melhor esforço": a ação está gravada, falhar aqui não pode virar erro da requisição.
const safeEmit = (presentationId: string, event: string, data: unknown) => {
  try {
    emitToRoom(getSocketIO(), presentationRoom(presentationId), event, data);
  } catch (err) {
    console.error(`(presentation socket) Falha ao emitir ${event}:`, err);
  }
};

/** Cronômetro de uma avaliação mudou (iniciar/pausar/zerar ou pausa automática pela vez/envio/encerramento). */
export const emitPresentationTimer = (
  presentationId: string,
  data: { evaluationId: string; projectId: string; timer: EvaluationTimerView | null },
) => safeEmit(presentationId, "presentation:timer", { presentationId, ...data });

/**
 * A apresentação mudou de um jeito que os participantes precisam reler (vez do projeto, início, encerramento) ou uma
 * avaliação começou/foi enviada ("evaluation" — muda o status do projeto e o progresso).
 */
export const emitPresentationChanged = (presentationId: string, reason: "turn" | "lifecycle" | "evaluation") =>
  safeEmit(presentationId, "presentation:changed", { presentationId, reason });

/** Cancelada (voltou para rascunho e as avaliações foram apagadas): quem está na apresentação recebe o aviso. */
export const emitPresentationCancelled = (
  presentationId: string,
  data: { presentationName: string; actorId: string; actorName: string | null },
) => safeEmit(presentationId, "presentation:changed", { presentationId, reason: "cancelled", ...data });
