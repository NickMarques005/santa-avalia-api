import { DateTime } from "luxon";
import { EventPeriod, EventPeriodSlot } from "@app-types/features/period/period.types";
import { BadRequestError } from "@utils/errors";

function daysBetween(fromDateStr: string, toDateStr: string): number {
  const from = DateTime.fromISO(fromDateStr);
  const to = DateTime.fromISO(toDateStr);
  return Math.round(to.diff(from, "days").days);
}

// luxon: 1 (segunda) .. 7 (domingo) -> convertido para 0 (domingo) .. 6 (sábado),
// mesma convenção usada em slot.weekdays (ver period.types.ts)
function weekdayOf(dateStr: string): number {
  return DateTime.fromISO(dateStr).weekday % 7;
}

/**
 * Verifica se um slot realmente ocorre em `dateStr`, resolvendo recorrência
 * (single/daily/weekly + interval), limites de vigência (effectiveStartDate/EndDate)
 * e exceções (excludedDates do slot e do período, includedDates do slot).
 */
export function slotOccursOnDate(
  slot: EventPeriodSlot,
  period: EventPeriod,
  dateStr: string,
): boolean {
  if (period.excludedDates?.includes(dateStr)) return false;
  if (slot.excludedDates?.includes(dateStr)) return false;
  if (slot.includedDates?.includes(dateStr)) return true;

  if (slot.effectiveStartDate && dateStr < slot.effectiveStartDate) return false;
  if (slot.effectiveEndDate && dateStr > slot.effectiveEndDate) return false;

  const interval = slot.interval && slot.interval > 0 ? slot.interval : 1;

  switch (slot.recurrence) {
    case "single":
      return slot.date === dateStr;
    case "daily": {
      const anchor = slot.effectiveStartDate ?? period.startDate ?? dateStr;
      const diff = daysBetween(anchor, dateStr);
      return diff >= 0 && diff % interval === 0;
    }
    case "weekly": {
      if (!slot.weekdays?.includes(weekdayOf(dateStr))) return false;
      const anchor = slot.effectiveStartDate ?? period.startDate ?? dateStr;
      const diffDays = daysBetween(anchor, dateStr);
      if (diffDays < 0) return false;
      return Math.floor(diffDays / 7) % interval === 0;
    }
    default:
      return false;
  }
}

// Não existe seletor de timezone em nenhum lugar do frontend (painel de
// período, form de edição do evento) — period.timezone/slot.timezone nunca
// são preenchidos na prática, sempre chegam undefined aqui. Sem esse
// default, o fallback pro luxon seria "UTC", e um horário digitado como
// "09:00" (intenção do usuário: 09h local, Brasil) virava 09:00Z (=06h em
// horário de Brasília) — foi exatamente o bug reportado nas sessões de
// evento. App é só para o público brasileiro (pt-BR, sem i18n), então
// "America/Sao_Paulo" é o default correto até que timezone por evento seja
// algo configurável de fato.
export const DEFAULT_EVENT_TIMEZONE = "America/Sao_Paulo";

export function combineDateAndTime(dateStr: string, timeStr: string, timezone?: string): Date {
  return DateTime.fromISO(`${dateStr}T${timeStr}`, { zone: timezone || DEFAULT_EVENT_TIMEZONE })
    .toUTC()
    .toJSDate();
}

function sortedTimes(times: Array<string | undefined>): string[] {
  return times.filter((t): t is string => Boolean(t)).sort();
}

/**
 * Data/hora real de início do evento: period.startDate combinado com o horário
 * de início mais cedo entre os slots que realmente ocorrem nesse primeiro dia
 * (resolvendo recorrência — não apenas olhando todos os slots do período,
 * já que um slot pode estar configurado só para dias posteriores).
 * Fallback: meia-noite de startDate, quando nenhum slot cobre o primeiro dia
 * (configuração incompleta/inconsistente) — nunca bloqueia o evento de ordenar.
 */
export function computeEventEffectiveStartAt(period?: EventPeriod | null): Date | null {
  const startDate = period?.startDate;
  if (!startDate) return null;

  const tz = period?.timezone || undefined;
  const slots = period?.slots ?? [];
  const matching = slots.filter((slot) => slotOccursOnDate(slot, period!, startDate));

  if (matching.length === 0) {
    return combineDateAndTime(startDate, "00:00", tz);
  }

  const times = sortedTimes(matching.map((slot) => slot.startTime));
  return combineDateAndTime(startDate, times[0] ?? "00:00", tz);
}

/**
 * Data/hora real de término do evento: period.endDate (ou startDate, se o
 * evento for de um único dia) combinado com o horário de término mais tarde
 * entre os slots que realmente ocorrem nesse último dia.
 * Fallback: fim do dia (23:59:59) do último dia, quando nenhum slot cobre.
 */
export function computeEventEffectiveEndAt(period?: EventPeriod | null): Date | null {
  const startDate = period?.startDate;
  if (!startDate) return null;
  const endDate = period?.endDate || startDate;

  const tz = period?.timezone || undefined;
  const slots = period?.slots ?? [];
  const matching = slots.filter((slot) => slotOccursOnDate(slot, period!, endDate));

  if (matching.length === 0) {
    return combineDateAndTime(endDate, "23:59:59", tz);
  }

  const times = sortedTimes(matching.map((slot) => slot.endTime));
  return combineDateAndTime(endDate, times[times.length - 1] ?? "23:59:59", tz);
}

/**
 * Valida que `effectiveStartDate`/`effectiveEndDate` de cada slot caem
 * dentro de `period.startDate`/`endDate`, quando ambos os lados existem
 * (RDN Sessões do Evento, checklist de backend #6). Slots `single` não têm
 * esses limites relevantes por si só (a data é fixa em `slot.date`).
 */
export function validatePeriodSlotBounds(period?: EventPeriod | null): void {
  if (!period?.slots?.length) return;

  for (const slot of period.slots) {
    if (slot.recurrence === "single") continue;

    if (
      slot.effectiveStartDate &&
      period.startDate &&
      slot.effectiveStartDate < period.startDate
    ) {
      throw new BadRequestError(
        `Slot "${slot.id}": effectiveStartDate não pode ser anterior ao início do período.`,
      );
    }
    if (
      slot.effectiveEndDate &&
      period.endDate &&
      slot.effectiveEndDate > period.endDate
    ) {
      throw new BadRequestError(
        `Slot "${slot.id}": effectiveEndDate não pode ser posterior ao fim do período.`,
      );
    }
  }
}
