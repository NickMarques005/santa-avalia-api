import { DateTime } from "luxon";
import { DEFAULT_EVENT_TIMEZONE } from "./effectiveEventDates.helper";

type DateLike = Date | string | number;

/** "30/09/2026 às 14:00" no fuso do evento (horário de Brasília) — datas guardadas em UTC, exibidas no fuso do evento. */
export const formatEventDateTime = (value: DateLike): string => {
  const date = value instanceof Date ? DateTime.fromJSDate(value) : typeof value === "number" ? DateTime.fromMillis(value) : DateTime.fromISO(value);
  return date
    .setZone(DEFAULT_EVENT_TIMEZONE)
    .setLocale("pt-BR")
    .toFormat("dd/LL/yyyy 'às' HH:mm");
};
