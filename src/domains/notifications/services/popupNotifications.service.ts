import { Types } from "mongoose";
import { NotificationRepository } from "../repositories/notification.repository";
import type { NotificationTrigger } from "../policy/notificationPolicy";
import { formatNotifications } from "@utils/helpers/format/formatNotification.helper";
import { PresentationModel } from "@domains/presentations/models/presentation.model";
import { AcademicEventModel } from "@domains/events/models/event.model";
import { UserModel } from "@domains/users/models/user.model";
import type { INotification } from "@app-types/models/notification.model.types";

/**
 * Avisos que o front mostra como popup (uma vez; o popup marca como lido ao dispensar, via read-batch). O "evento
 * começou" segue no fluxo próprio de progresso do evento (event-progress).
 */
export const POPUP_TRIGGERS = [
  "presentation_started",
  "presentation_finished",
  "results_published",
  "account_role_changed",
  // Evento encerrado: no horário (event_completed) ou antes (event_schedule_changed com metadata.popup); cancelado idem.
  "event_completed",
  "event_schedule_changed",
] as const satisfies readonly NotificationTrigger[];

const CATCH_UP_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;
const FINISHED_EVENT_STATUSES = new Set(["closed", "completed"]);

type Content = { presentationId?: string; eventId?: string; newRole?: string; metadata?: { popup?: string } };
const contentOf = (doc: INotification) => (doc.content ?? {}) as Content;

/** Catch-up: só o que ainda faz sentido mostrar agora. */
export const listUnseenPopups = async (userId: Types.ObjectId) => {
  const docs = await NotificationRepository.findUnseenByTriggers(
    userId,
    [...POPUP_TRIGGERS],
    new Date(Date.now() - CATCH_UP_WINDOW_MS),
  );
  if (docs.length === 0) return [];

  const presentationIds = new Set<string>();
  const eventIds = new Set<string>();
  for (const doc of docs) {
    const { presentationId, eventId } = contentOf(doc as INotification);
    if (presentationId && Types.ObjectId.isValid(presentationId)) presentationIds.add(presentationId);
    if (eventId && Types.ObjectId.isValid(eventId)) eventIds.add(eventId);
  }

  const [presentations, events, user] = await Promise.all([
    presentationIds.size
      ? PresentationModel.find({
          _id: { $in: [...presentationIds] },
          isDeleted: { $ne: true },
          $or: [{ creatorId: userId }, { "participants.userId": userId }],
        })
          .select("status")
          .lean()
      : [],
    eventIds.size
      ? AcademicEventModel.find({ _id: { $in: [...eventIds] }, isDeleted: { $ne: true } }).select("status").lean()
      : [],
    UserModel.findById(userId).select("role").lean(),
  ]);
  const presentationStatus = new Map(presentations.map((p: any) => [String(p._id), p.status as string]));
  const eventStatus = new Map(events.map((e: any) => [String(e._id), e.status as string]));
  const isFinishedEvent = (eventId?: string) => FINISHED_EVENT_STATUSES.has(eventStatus.get(eventId ?? "") ?? "");

  // Cargo: só o último aviso, e só se ainda é o cargo atual (trocas seguidas não empilham popups).
  const lastRoleChange = [...docs].reverse().find((doc) => doc.trigger === "account_role_changed");

  const eligible = docs.filter((doc) => {
    const content = contentOf(doc as INotification);
    switch (doc.trigger) {
      case "presentation_started":
        return presentationStatus.get(content.presentationId ?? "") === "in_progress";
      case "presentation_finished":
        return presentationStatus.get(content.presentationId ?? "") === "finished";
      case "results_published":
        return eventStatus.has(content.eventId ?? "");
      case "event_completed":
        return isFinishedEvent(content.eventId);
      case "event_schedule_changed":
        // Encerrado antes do previsto ou cancelado: só enquanto o evento segue nesse estado (retirar o cancelamento apaga o popup).
        if (content.metadata?.popup === "event_cancelled") return eventStatus.get(content.eventId ?? "") === "cancelled";
        return content.metadata?.popup === "event_closed" && isFinishedEvent(content.eventId);
      case "account_role_changed":
        return doc === lastRoleChange && content.newRole === user?.role;
      default:
        return false;
    }
  });

  return formatNotifications(eligible as INotification[]);
};
