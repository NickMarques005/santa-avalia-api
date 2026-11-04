import { DateTime } from "luxon";
import { DEFAULT_EVENT_TIMEZONE } from "./effectiveEventDates.helper";

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Instante em que um prazo de evento vence. Prazo só com data (`YYYY-MM-DD`, o que o seletor do front envia) vale até
 * o FIM desse dia no fuso do evento — "prazo dia 20" inclui o dia 20 inteiro. Data e hora (ISO) vale naquele instante.
 * `null` = ausente ou inválido.
 */
export const parseDeadlineInstant = (deadline: string | null | undefined): Date | null => {
  if (!deadline) return null;
  const parsed = DATE_ONLY.test(deadline)
    ? DateTime.fromISO(deadline, { zone: DEFAULT_EVENT_TIMEZONE }).endOf("day")
    : DateTime.fromISO(deadline, { setZone: true });
  return parsed.isValid ? parsed.toJSDate() : null;
};

export const isValidDeadline = (deadline: string): boolean => parseDeadlineInstant(deadline) !== null;

/** Prazo vencido? Ausente/inválido nunca vence (sem prazo). */
export const isDeadlinePassed = (deadline: string | null | undefined, now: Date = new Date()): boolean => {
  const instant = parseDeadlineInstant(deadline);
  return instant !== null && now.getTime() > instant.getTime();
};
