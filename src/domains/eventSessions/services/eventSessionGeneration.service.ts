import { DateTime } from "luxon";
import { Types } from "mongoose";
import { BadRequestError } from "@utils/errors";
import { EventPeriod, EventPeriodSlot } from "@app-types/features/period/period.types";
import { IEventSession } from "@app-types/models/eventSession.model.types";
import { EventSession } from "@app-types/features/eventSession/eventSession.types";
import { slotOccursOnDate, combineDateAndTime } from "@domains/events/helpers/effectiveEventDates.helper";
import { emitResourceSocket } from "@domains/events/helpers/emitResourceSocket.helper";
import formatEntityId from "@utils/helpers/format/formatEntityId.helpers";
import { EventSessionRepository } from "../repositories/eventSession.repository";
import { ProjectSessionAssignmentRepository } from "../repositories/projectSessionAssignment.repository";

interface ExpansionCandidate {
  slotId: string;
  date: string;
  startsAt: Date;
  endsAt: Date;
  timezone: string | null;
}

const keyOf = (slotId: string, date: string) => `${slotId}::${date}`;

const upperBoundFor = (slot: EventPeriodSlot, period: EventPeriod): string | null =>
  period.endDate ?? slot.effectiveEndDate ?? null;

/**
 * Expande `period` em candidatos (slotId, date) → horários concretos,
 * reaproveitando `slotOccursOnDate` (já testado contra recurrence/
 * effectiveStartDate-EndDate/excludedDates/includedDates — RDN §2).
 */
function buildExpansion(period: EventPeriod | null | undefined): Map<string, ExpansionCandidate> {
  const map = new Map<string, ExpansionCandidate>();
  if (!period?.slots?.length) return map;

  for (const slot of period.slots) {
    const tz = slot.timezone || period.timezone || undefined;

    if (slot.recurrence === "single") {
      const date = slot.date;
      if (date && slotOccursOnDate(slot, period, date)) {
        map.set(keyOf(slot.id, date), {
          slotId: slot.id,
          date,
          startsAt: combineDateAndTime(date, slot.startTime, tz),
          endsAt: combineDateAndTime(date, slot.endTime, tz),
          timezone: tz ?? null,
        });
      }
      continue;
    }

    if (!period.startDate) continue;
    const upperBound = upperBoundFor(slot, period);
    if (!upperBound) {
      throw new BadRequestError(
        `Slot "${slot.id}": recorrência "${slot.recurrence}" precisa de EventPeriod.endDate ou de effectiveEndDate próprio para gerar sessões.`,
      );
    }

    let cursor = DateTime.fromISO(period.startDate);
    const end = DateTime.fromISO(upperBound);
    while (cursor <= end) {
      const dateStr = cursor.toISODate() as string;
      if (slotOccursOnDate(slot, period, dateStr)) {
        map.set(keyOf(slot.id, dateStr), {
          slotId: slot.id,
          date: dateStr,
          startsAt: combineDateAndTime(dateStr, slot.startTime, tz),
          endsAt: combineDateAndTime(dateStr, slot.endTime, tz),
          timezone: tz ?? null,
        });
      }
      cursor = cursor.plus({ days: 1 });
    }
  }

  return map;
}

export interface SyncEventSessionsResult {
  created: number;
  updated: number;
  deleted: number;
  orphanedSessions: EventSession[];
}

const fmt = (doc: unknown): EventSession =>
  formatEntityId(doc, { removeV: true, dateToIso: true, deep: true }) as EventSession;

/**
 * Sincroniza EventSession com a expansão atual de EventPeriod — gera na
 * criação do evento (RDN §2) e reconcilia na edição de período (RDN §6).
 * Sempre chamada de forma síncrona (await) antes da resposta HTTP subir —
 * só o emit de socket ao final é best-effort.
 */
export const syncEventSessionsForPeriod = async (
  eventId: string,
  period: EventPeriod | null | undefined,
  actorUserId?: string | null,
): Promise<SyncEventSessionsResult> => {
  const eventOid = new Types.ObjectId(eventId);
  const newExpansion = buildExpansion(period);

  const existing = await EventSessionRepository.findAllByEventId(eventId);
  const existingByKey = new Map(existing.map((s) => [keyOf(s.slotId, s.date), s]));

  const toCreate: Array<Partial<IEventSession>> = [];
  const updatePromises: Promise<unknown>[] = [];

  for (const [key, candidate] of newExpansion) {
    const match = existingByKey.get(key);
    if (match) {
      updatePromises.push(
        EventSessionRepository.updateById(String(match._id), {
          startsAt: candidate.startsAt,
          endsAt: candidate.endsAt,
          timezone: candidate.timezone,
          orphaned: false,
        }),
      );
    } else {
      toCreate.push({
        eventId: eventOid,
        slotId: candidate.slotId,
        date: candidate.date,
        startsAt: candidate.startsAt,
        endsAt: candidate.endsAt,
        timezone: candidate.timezone,
        title: null,
        description: null,
        location: null,
        isVirtual: null,
        orphaned: false,
      });
    }
  }

  const assignedSessionIds = new Set(
    await ProjectSessionAssignmentRepository.distinctAssignedSessionIdsByEvent(eventId),
  );

  const toOrphanIds: Types.ObjectId[] = [];
  const toDeleteIds: Types.ObjectId[] = [];

  for (const [key, session] of existingByKey) {
    if (newExpansion.has(key)) continue;

    const hasCustomFields =
      session.title != null ||
      session.description != null ||
      session.location != null ||
      session.isVirtual != null;
    const hasAssignment = assignedSessionIds.has(String(session._id));

    if (hasCustomFields || hasAssignment) {
      toOrphanIds.push(session._id);
    } else {
      toDeleteIds.push(session._id);
    }
  }

  await Promise.all([
    ...updatePromises,
    EventSessionRepository.insertMany(toCreate),
    EventSessionRepository.markOrphaned(toOrphanIds),
    EventSessionRepository.deleteManyByIds(toDeleteIds),
  ]);

  if (toDeleteIds.length) {
    // No-op na prática (só entram aqui sessões sem designação) — cascata de
    // segurança mesmo assim.
    await ProjectSessionAssignmentRepository.deleteByEventSessionIds(toDeleteIds);
  }

  const orphanedDocs = await EventSessionRepository.findByIds(toOrphanIds);
  const orphanedSessions = orphanedDocs.map(fmt);

  try {
    emitResourceSocket(eventId, "session", "sessions_regenerated", eventId, actorUserId ?? "system", {
      orphanedSessions,
    });
  } catch (err) {
    console.error("(syncEventSessionsForPeriod) Falha ao emitir socket:", err);
  }

  return {
    created: toCreate.length,
    updated: updatePromises.length,
    deleted: toDeleteIds.length,
    orphanedSessions,
  };
};
