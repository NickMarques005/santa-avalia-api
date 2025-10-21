// src/domains/events/services/eventSchedule.service.ts
import { DateTime } from "luxon";
import { RRule } from "rrule";
import { AcademicEventDocument } from "@app-types/models/event.model.types";
import EventScheduleModel from "../models/eventSchedule.model";

/**
 * Gera/upserta EventSchedule para um evento dentro da janela [windowStartISO, windowEndISO]
 * - event.period.slots é esperado (cada slot tem: id, recurrence, date?, startTime, endTime, timezone?, interval?, weekdays?)
 * - startTime/endTime em "HH:mm"
 */
export async function generateSchedulesForEvent(
  event: AcademicEventDocument,
  windowStartISO: string,
  windowEndISO: string
) {
  const created: any[] = [];
  const period = event.period;
  if (!period || !Array.isArray(period.slots)) return created;

  const windowStart = DateTime.fromISO(windowStartISO, { zone: "utc" });
  const windowEnd = DateTime.fromISO(windowEndISO, { zone: "utc" });

  for (const slot of period.slots) {
    const tz = slot.timezone || period.timezone || "UTC";

    // --------------- SINGLE ----------------
    if (slot.recurrence === "single") {
      if (!slot.date) continue;
      const startLocal = DateTime.fromISO(`${slot.date}T${slot.startTime}`, { zone: tz });
      const endLocal = DateTime.fromISO(`${slot.date}T${slot.endTime}`, { zone: tz });

      const startsAt = startLocal.toUTC().toJSDate();
      const endsAt = endLocal.toUTC().toJSDate();

      if (startLocal.toUTC() < windowStart || startLocal.toUTC() > windowEnd) continue;

      const q = { eventId: event._id, slotId: slot.id, startsAt };
      const doc = {
        eventId: event._id,
        slotId: slot.id,
        slotSnapshot: slot,
        startsAt,
        endsAt,
        timezone: tz,
        status: "scheduled",
      };

      const upserted = await EventScheduleModel.findOneAndUpdate(q, { $setOnInsert: doc }, { upsert: true, new: true }).lean();
      created.push(upserted);
      continue;
    }

    // --------------- DAILY / WEEKLY ----------------
    // Constrói RRule para gerar datas dentro da janela (baseadas em timezone)
    const freq = slot.recurrence === "daily" ? RRule.DAILY : RRule.WEEKLY;
    const interval = slot.interval || 1;

    // dtstart e until devem ser fornecidos como JS Date — vamos criar a janela em tz,
    // mas transformar para Date para o rrule (rrule usa JS Date UTC; lidamos com local times abaixo)
    const dtStartLocal = windowStart.setZone(tz).startOf("day").toJSDate();
    const dtUntilLocal = windowEnd.setZone(tz).endOf("day").toJSDate();

    const rruleOptions: any = { freq, interval, dtstart: dtStartLocal, until: dtUntilLocal };

    if (slot.weekdays && slot.weekdays.length > 0) {
      // Assumindo slot.weekdays: 0 = Sunday ... 6 = Saturday
      const map = [RRule.SU, RRule.MO, RRule.TU, RRule.WE, RRule.TH, RRule.FR, RRule.SA];
      rruleOptions.byweekday = slot.weekdays.map((d: number) => map[d]);
    }

    const rule = new RRule(rruleOptions);
    const occurrences = rule.all();

    for (const occ of occurrences) {
      // occ é uma JS Date (em UTC). Precisamos recompor data local no timezone do slot
      const occInTZ = DateTime.fromJSDate(occ, { zone: tz });
      // agora combine com startTime/endTime do slot (horas/minutos) naquela data em tz
      const [sh, sm] = (slot.startTime || "00:00").split(":").map(Number);
      const [eh, em] = (slot.endTime || "00:00").split(":").map(Number);

      const startsAt = DateTime.fromObject(
        { year: occInTZ.year, month: occInTZ.month, day: occInTZ.day, hour: sh, minute: sm },
        { zone: tz }
      ).toUTC().toJSDate();

      const endsAt = DateTime.fromObject(
        { year: occInTZ.year, month: occInTZ.month, day: occInTZ.day, hour: eh, minute: em },
        { zone: tz }
      ).toUTC().toJSDate();

      // garante janela
      if (DateTime.fromJSDate(startsAt) < windowStart || DateTime.fromJSDate(startsAt) > windowEnd) continue;

      const q = { eventId: event._id, slotId: slot.id, startsAt };
      const doc = {
        eventId: event._id,
        slotId: slot.id,
        slotSnapshot: slot,
        startsAt,
        endsAt,
        timezone: tz,
        status: "scheduled",
      };

      const upserted = await EventScheduleModel.findOneAndUpdate(q, { $setOnInsert: doc }, { upsert: true, new: true }).lean();
      created.push(upserted);
    }
  }

  return created;
}