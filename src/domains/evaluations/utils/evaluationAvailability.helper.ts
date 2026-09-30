import type { EvaluationStatus } from "@app-types/models/evaluation.model.types";

/**
 * Disponibilidade de uma avaliação com `restrictedToSessionPeriod` (plano 2.D). O status PERSISTIDO
 * (`scheduled`/`available`) só é decidido na criação; aqui ele é recalculado a cada leitura e a cada tentativa
 * de começar a avaliação, porque o relógio anda e nenhum job muda status por sessão (D2).
 *
 * Políticas:
 * - A restrição vale para COMEÇAR. Quem iniciou dentro da janela (`in_progress`/`paused`) pode terminar depois
 *   que ela fecha — o prazo final é o fim do evento, que as guardas de evento (Fase 4) e o encerramento cobrem.
 * - Sem sessão vinculada NÃO há o que restringir: o `sessionMode` padrão do evento é "free" (nenhuma sessão
 *   atribuída) e `restrictedToSessionPeriod` é `true` por padrão — tratar "sem sessão" como fechado bloquearia
 *   todo evento comum. Em "assigned" a prontidão de publicação já exige sessão em todos os vínculos.
 */
export interface SessionWindow {
  startsAt: Date;
  endsAt: Date;
}

export type AvailabilityReason = "before_session" | "after_session";

export interface EvaluationAvailability {
  open: boolean;
  reason: AvailabilityReason | null;
}

export const evaluateAvailability = (
  restrictedToSessionPeriod: boolean,
  window: SessionWindow | null | undefined,
  now: Date = new Date(),
): EvaluationAvailability => {
  if (!restrictedToSessionPeriod || !window) return { open: true, reason: null };
  const t = now.getTime();
  if (t < window.startsAt.getTime()) return { open: false, reason: "before_session" };
  if (t > window.endsAt.getTime()) return { open: false, reason: "after_session" };
  return { open: true, reason: null };
};

/** Status efetivo para exibição: só `scheduled`/`available` são derivados; os demais são fatos já gravados. */
export const deriveEvaluationStatus = (
  persisted: EvaluationStatus,
  availability: EvaluationAvailability,
): EvaluationStatus => {
  if (persisted !== "scheduled" && persisted !== "available") return persisted;
  return availability.open ? "available" : "scheduled";
};

/** `scheduled`/`available` = ainda não começou — é o único estado em que a janela de sessão bloqueia. */
export const isNotStartedStatus = (status: EvaluationStatus): boolean => status === "scheduled" || status === "available";
