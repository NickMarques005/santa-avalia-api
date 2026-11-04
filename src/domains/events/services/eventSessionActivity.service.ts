import { AcademicEventModel } from "../models/event.model";
import { EventSessionModel } from "@domains/eventSessions/models/eventSession.model";
import { recordEventActivity } from "@domains/activities/services/eventActivity.service";
import { bold } from "@domains/activities/helpers/activityMarkup.helper";
import { formatEventDateTime } from "../helpers/eventDateFormat.helper";
import { notifyLiveEvent } from "./eventLiveNotifications.service";

/**
 * Atividades "sessão começou" / "sessão foi concluída" do evento em andamento. Sessão não tem job próprio: o varredor do
 * loop de manutenção compara o relógio com `startsAt`/`endsAt` e a reivindicação do marcador (`startedActivityAt` /
 * `completedActivityAt`) é atômica — só quem grava registra. Só olha o último dia, para não "reviver" sessões antigas
 * ao ligar a rotina num evento que já vinha rodando.
 */
const LOOKBACK_MS = 24 * 60 * 60 * 1000;

type Marker = "startedActivityAt" | "completedActivityAt";

export interface SessionActivitySweepReport {
  started: number;
  completed: number;
}

export const runSessionActivitySweep = async (now: Date = new Date()): Promise<SessionActivitySweepReport> => {
  const events = await AcademicEventModel.find({ status: "in_progress", isDeleted: { $ne: true }, isArchived: { $ne: true } })
    .select("name period")
    .lean()
    .exec();
  const report: SessionActivitySweepReport = { started: 0, completed: 0 };
  if (events.length === 0) return report;

  const eventById = new Map(events.map((event) => [String(event._id), event]));
  const eventIds = Array.from(eventById.keys());
  const since = new Date(now.getTime() - LOOKBACK_MS);

  const run = async (marker: Marker, window: Record<string, unknown>, kind: "session-started" | "session-completed") => {
    const sessions = await EventSessionModel.find({
      eventId: { $in: eventIds },
      orphaned: { $ne: true },
      [marker]: null,
      ...window,
    })
      .lean()
      .exec();

    let recorded = 0;
    for (const session of sessions) {
      const claimed = await EventSessionModel.findOneAndUpdate({ _id: session._id, [marker]: null }, { $set: { [marker]: now } }).lean().exec();
      if (!claimed) continue; // outra instância já registrou

      const eventId = String(session.eventId);
      const slot = eventById.get(eventId)?.period?.slots?.find((candidate: { id?: string }) => candidate.id === session.slotId);
      const title = session.title ?? (slot as { meta?: { title?: string } } | undefined)?.meta?.title ?? null;
      const label = title ? bold(title) : `de ${formatEventDateTime(session.startsAt)}`;

      try {
        await recordEventActivity({
          eventId,
          kind,
          scope: "event-info",
          message: kind === "session-started" ? `A sessão ${label} começou.` : `A sessão ${label} foi concluída.`,
          entity: { type: "event-info", label: title ?? eventById.get(eventId)?.name ?? "" },
          resources: { resourceId: String(session._id) },
        });
        recorded++;
        const plainLabel = title ? `"${title}"` : `de ${formatEventDateTime(session.startsAt)}`;
        await notifyLiveEvent(eventId, {
          subType: kind === "session-started" ? "session_started" : "session_completed",
          title: kind === "session-started" ? "Sessão começou" : "Sessão concluída",
          message: kind === "session-started" ? `A sessão ${plainLabel} começou.` : `A sessão ${plainLabel} foi concluída.`,
          dedupeKey: `live-${kind}:${session._id}`,
        });
      } catch (err) {
        console.error("❌ (eventSessionActivity) Falha ao registrar a atividade da sessão:", err);
        await EventSessionModel.updateOne({ _id: session._id }, { $set: { [marker]: null } }).exec(); // a próxima passada tenta de novo
      }
    }
    return recorded;
  };

  report.started = await run("startedActivityAt", { startsAt: { $lte: now, $gte: since } }, "session-started");
  report.completed = await run("completedActivityAt", { endsAt: { $lte: now, $gte: since } }, "session-completed");
  return report;
};
