import { Types } from "mongoose";
import { DateTime } from "luxon";
import { DEFAULT_EVENT_TIMEZONE } from "@domains/events/helpers/effectiveEventDates.helper";
import { EventLocation } from "@app-types/features/event/event.structure.types";
import { EventPeriod, EventPeriodSlot } from "@app-types/features/period/period.types";
import {
  PublicDisciplineItem,
  PublicEventDetails,
  PublicEventExtension,
  PublicEventItem,
  PublicEventOption,
  PublicPerson,
  PublicProjectPreview,
} from "../dtos/publicEvent.dto";
import {
  PublicEventDetailRow,
  PublicEventListRow,
  PublicEventRefRow,
  PublicPersonRow,
} from "../repositories/publicEvent.repository";
import { PublicProjectPreviewRow } from "../repositories/publicProject.repository";
import { resolveDisplayFlags, toPublicEventStatus } from "./publicVisibility.helper";
import { isResultsPublic } from "./publicResults.helper";

/**
 * Mappers de saída da área pública de eventos. Montam o objeto CAMPO A CAMPO (whitelist): nada de
 * `...row`, `createEntityFormatter` ou `formatEntityId` — esses serializam tudo em profundidade e
 * vazariam `settings`, `uid`, `lifecycle` etc. caso a projeção do repository mude algum dia.
 */

/** Quantos membros aparecem na prévia do detalhe (organizadores primeiro). */
export const PUBLIC_MEMBER_PREVIEW_LIMIT = 8;

export const toIsoString = (value: Date | string | null | undefined): string | null => {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
};

/** O fim que vale: a prorrogação, quando posterior ao fim original (mesma regra de `getScheduledEndAt`). */
export function resolvePublicEndDate(row: {
  effectiveEndAt?: Date | null;
  extendedEndAt?: Date | null;
}): string | null {
  const { effectiveEndAt, extendedEndAt } = row;
  if (extendedEndAt && (!effectiveEndAt || extendedEndAt.getTime() > effectiveEndAt.getTime())) {
    return toIsoString(extendedEndAt);
  }
  return toIsoString(effectiveEndAt);
}

/** Teto defensivo de dias estendidos devolvidos (cada prorrogação vale até 30 dias). */
const PUBLIC_EXTENSION_DAYS_LIMIT = 90;

/**
 * Prorrogação visível ao público: só existe quando `extendedEndAt` passa do fim original (`effectiveEndAt`).
 * Os dias estendidos são os que vêm DEPOIS do dia do fim original até o dia do novo fim, no fuso do evento
 * (prorrogar só algumas horas no mesmo dia não cria dia novo, mas continua marcada como prorrogação).
 */
export function resolvePublicExtension(
  row: { effectiveEndAt?: Date | null; extendedEndAt?: Date | null },
  timezone: string = DEFAULT_EVENT_TIMEZONE,
): PublicEventExtension | null {
  const { effectiveEndAt, extendedEndAt } = row;
  if (!effectiveEndAt || !extendedEndAt || extendedEndAt.getTime() <= effectiveEndAt.getTime()) return null;

  const last = DateTime.fromJSDate(extendedEndAt, { zone: timezone }).startOf("day");
  let cursor = DateTime.fromJSDate(effectiveEndAt, { zone: timezone }).startOf("day").plus({ days: 1 });
  const days: string[] = [];
  while (cursor <= last && days.length < PUBLIC_EXTENSION_DAYS_LIMIT) {
    days.push(cursor.toISODate()!);
    cursor = cursor.plus({ days: 1 });
  }

  return { previousEndAt: effectiveEndAt.toISOString(), newEndAt: extendedEndAt.toISOString(), days };
}

export function mapPublicEventItem(row: PublicEventListRow, projectCount: number): PublicEventItem {
  return {
    id: String(row._id),
    slug: row.slug,
    name: row.name,
    shortDescription: row.shortDescription ?? null,
    imageUrl: row.image?.url ?? null,
    // As queries só devolvem upcoming/in_progress/closed/completed (ver `buildPublicEventFilter`).
    status: toPublicEventStatus(row.status),
    startDate: toIsoString(row.effectiveStartAt),
    endDate: resolvePublicEndDate(row),
    locationName: row.location?.name ?? null,
    memberCount: row.memberCount ?? 0,
    // Projetos escondidos pelo organizador não vazam nem pela contagem.
    projectCount: resolveDisplayFlags(row.display).showProjects ? projectCount : 0,
  };
}

export function mapPublicProjectPreview(row: PublicProjectPreviewRow): PublicProjectPreview {
  return { id: String(row._id), name: row.name, avatarUrl: row.image?.url ?? null };
}

export function mapPublicEventOption(row: PublicEventRefRow): PublicEventOption {
  return { slug: row.slug, name: row.name, imageUrl: row.image?.url ?? null };
}

export function mapPublicPerson(row: PublicPersonRow): PublicPerson {
  return {
    id: String(row._id),
    name: row.name,
    username: row.username ?? null,
    avatarUrl: row.avatar ? row.avatar : null,
  };
}

export function mapPublicLocation(
  location: EventLocation | null | undefined,
): EventLocation | null {
  if (!location) return null;
  const { name, address, latitude, longitude } = location;
  if (name == null && address == null && latitude == null && longitude == null) return null;
  return { name, address, latitude, longitude };
}

const mapPublicSlot = (slot: EventPeriodSlot): EventPeriodSlot => {
  const mapped = {
    id: slot.id,
    recurrence: slot.recurrence,
    startTime: slot.startTime,
    endTime: slot.endTime,
    timezone: slot.timezone,
    effectiveStartDate: slot.effectiveStartDate,
    effectiveEndDate: slot.effectiveEndDate,
    interval: slot.interval,
    weekdays: slot.weekdays,
    excludedDates: slot.excludedDates,
    includedDates: slot.includedDates,
    ...(slot.recurrence === "single" ? { date: slot.date } : {}),
    meta: slot.meta
      ? {
          title: slot.meta.title,
          description: slot.meta.description,
          location: slot.meta.location,
          isVirtual: slot.meta.isVirtual,
        }
      : undefined,
  };
  return mapped as EventPeriodSlot;
};

/** Período completo (o front expande os slots em dias); sem `_id` de subdocumento nem campo extra. */
export function mapPublicPeriod(period: EventPeriod | null | undefined): EventPeriod | null {
  if (!period) return null;
  return {
    id: period.id,
    startDate: period.startDate,
    endDate: period.endDate ?? null,
    timezone: period.timezone,
    slots: (period.slots ?? []).map(mapPublicSlot),
    excludedDates: period.excludedDates ?? [],
    meta: period.meta
      ? {
          name: period.meta.name,
          description: period.meta.description,
          defaultLocation: period.meta.defaultLocation,
        }
      : undefined,
  };
}

export interface MapPublicEventDetailsContext {
  canonicalSlug: string;
  projectCount: number;
  disciplineCount: number;
  /** Usuários resolvidos (organizadores e prévia de membros) por id. */
  people: Map<string, PublicPersonRow>;
}

const pickPeople = (ids: Types.ObjectId[], people: Map<string, PublicPersonRow>): PublicPerson[] =>
  ids.flatMap((id) => {
    const person = people.get(String(id));
    return person ? [mapPublicPerson(person)] : [];
  });

export function mapPublicEventDetails(
  row: PublicEventDetailRow,
  ctx: MapPublicEventDetailsContext,
): PublicEventDetails {
  const display = resolveDisplayFlags(row.display);

  const organizerIds = row.organizerIds ?? [];
  const previewIds = [
    ...new Map(
      [...organizerIds, ...(row.memberPreviewIds ?? [])].map((id) => [String(id), id] as const),
    ).values(),
  ].slice(0, PUBLIC_MEMBER_PREVIEW_LIMIT);

  return {
    ...mapPublicEventItem(row, ctx.projectCount),
    canonicalSlug: ctx.canonicalSlug,
    description: row.description ?? null,
    period: mapPublicPeriod(row.period),
    extension: resolvePublicExtension(row, row.period?.timezone),
    location: mapPublicLocation(row.location),
    organizers: display.showMembers ? pickPeople(organizerIds, ctx.people) : [],
    members: display.showMembers ? pickPeople(previewIds, ctx.people) : [],
    disciplineCount: display.showDisciplines ? ctx.disciplineCount : 0,
    tags: [],
    display,
    results: {
      published: isResultsPublic(row),
      publishedAt: isResultsPublic(row) ? toIsoString(row.resultsPublishedAt) : null,
    },
  };
}

/** Disciplinas já vêm mapeadas de `buildDisciplinesBucket`; aqui só fixa o shape público. */
export const mapPublicDiscipline = (discipline: {
  id: string;
  name: string;
  description?: string | null;
  avatarUrl?: string | null;
}): PublicDisciplineItem => ({
  id: discipline.id,
  name: discipline.name,
  description: discipline.description ?? null,
  avatarUrl: discipline.avatarUrl ?? null,
});
