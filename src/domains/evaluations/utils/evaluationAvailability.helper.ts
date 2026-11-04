import type { EvaluationStatus } from "@app-types/models/evaluation.model.types";

/**
 * Disponibilidade de uma avaliação com `restrictedToSessionPeriod` (plano 2.D). O status PERSISTIDO
 * (`scheduled`/`available`) só é decidido na criação; aqui ele é recalculado a cada leitura e a cada tentativa
 * de começar a avaliação, porque o relógio anda e nenhum job muda status por sessão (D2).
 *
 * Políticas:
 * - A janela só impede COMEÇAR ANTES de abrir (`before_session`). Depois que ela fecha (`after_session`) a avaliação
 *   não iniciada fica `overdue` (atrasada) mas segue respondível — quem iniciar aí é marcado `startedLate`; quem iniciou
 *   dentro da janela (`in_progress`) termina normalmente. O prazo final é o fim do evento, que as guardas de evento
 *   (Fase 4) e o encerramento (`not_evaluated`) cobrem.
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

/**
 * Status efetivo para exibição: só `scheduled`/`available` são derivados; os demais são fatos já gravados.
 * Janela ainda não aberta ⇒ `scheduled`; aberta ⇒ `available`; já fechada sem a avaliação ter começado ⇒ `overdue`
 * (atrasada — ainda pode ser respondida até o fim do evento, ver `resolveEvaluationEditBlock`).
 */
export const deriveEvaluationStatus = (
  persisted: EvaluationStatus,
  availability: EvaluationAvailability,
): EvaluationStatus => {
  if (persisted !== "scheduled" && persisted !== "available") return persisted;
  if (availability.open) return "available";
  return availability.reason === "after_session" ? "overdue" : "scheduled";
};

/** Começar agora seria começar ATRASADO: avaliação não iniciada, vínculo restrito e a sessão já terminou. */
export const isLateStart = (
  status: EvaluationStatus,
  restrictedToSessionPeriod: boolean,
  window: SessionWindow | null | undefined,
  now: Date = new Date(),
): boolean =>
  isNotStartedStatus(status) && evaluateAvailability(restrictedToSessionPeriod, window, now).reason === "after_session";

/** `scheduled`/`available` = ainda não começou — é o único estado em que a janela de sessão bloqueia. */
export const isNotStartedStatus = (status: EvaluationStatus): boolean => status === "scheduled" || status === "available";
