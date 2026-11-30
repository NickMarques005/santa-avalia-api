// Consultas usadas por eventSessionActivity.service (extraídas do service: só acesso a dados, sem regra).
import { AcademicEventModel } from "../models/event.model";
import { EventSessionModel } from "@domains/eventSessions/models/eventSession.model";

export const findEventsForSessionActivitySweep = () =>
    AcademicEventModel.find({ status: "in_progress", isDeleted: { $ne: true }, isArchived: { $ne: true } })
        .select("name period")
        .lean()
        .exec();

export const findEventSessionsForRun = (eventIds: string[], marker: string, window: Record<string, unknown>) =>
    EventSessionModel.find({
          eventId: { $in: eventIds },
          orphaned: { $ne: true },
          [marker]: null,
          ...window,
        })
          .lean()
          .exec();
