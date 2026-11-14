import { bold } from "@utils/helpers/format/inlineMarkup.helper";
import { Types } from "mongoose";
import { NotificationService } from "@domains/notifications/services/notification.service";
import { NotificationRepository } from "@domains/notifications/repositories/notification.repository";
import type { AcademicEvent } from "@app-types/features/event/event.types";
import type { EventMainTaskKey } from "@app-types/features/event/eventMainTask.types";
import { AcademicEventModel } from "../models/event.model";

/**
 * Marcos/fases do checklist do evento (EventMainTask) como notificação persistente: quem estava online vê o toast
 * pelo socket e marca como visto; quem estava fora vê o toast ao entrar no app (catch-up). Só in-app (política
 * `event_progress`) — informativo, sem ação nem prazo.
 */

/** Passada essa janela o aviso fica só no sino (sem toast no catch-up). */
const CATCH_UP_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;
/** Evento já encerrado/cancelado não ganha toast de "conquista" atrasado. */
const CATCH_UP_EVENT_STATUSES = ["draft", "upcoming", "in_progress"];

export type EventProgressItem =
  | { kind: "task"; key: EventMainTaskKey; completedTasks: number; totalTasks: number }
  | { kind: "phase"; phase: number; nextPhase: number | null };

const progressKeyOf = (item: EventProgressItem) => (item.kind === "task" ? `task:${item.key}` : `phase:${item.phase}`);

/** Membros ∪ organizadores do evento NO MOMENTO da conclusão: quem entra depois não recebe o histórico. */
export const notifyEventProgress = async (event: AcademicEvent, items: EventProgressItem[]) => {
  const recipients = Array.from(
    new Set([...(event.memberIds ?? []), ...(event.organizerIds ?? [])].map(String).filter(Boolean)),
  );
  if (recipients.length === 0 || items.length === 0) return;

  const results = await Promise.allSettled(
    items.flatMap((item) => {
      const progressKey = progressKeyOf(item);
      return recipients.map((userId) =>
        NotificationService.dispatchNotification({
          userId,
          type: "event",
          trigger: "event_progress",
          subType: item.kind === "task" ? "main_task_completed" : "main_task_phase_completed",
          title: item.kind === "task" ? "Marco concluído" : `Fase ${item.phase} concluída`,
          message:
            item.kind === "task"
              ? `Um marco do evento ${bold(event.name)} foi concluído.`
              : `A fase ${item.phase} do evento ${bold(event.name)} foi concluída.`,
          dedupeKey: `event-progress:${event.id}:${progressKey}`,
          content: {
            eventId: event.id,
            eventName: event.name,
            metadata: { progressKey, ...item },
          },
        }),
      );
    }),
  );
  const failed = results.filter((r) => r.status === "rejected").length;
  if (failed > 0) console.error(`(eventProgressNotifications) ${failed} notificações de progresso não foram enfileiradas.`);
};

/**
 * Avisos de progresso ainda não vistos pelo usuário que valem um toast agora: recentes, de evento em andamento/
 * rascunho e do qual ele ainda faz parte. O resto continua não lido no sino.
 */
export const listUnseenEventProgress = async (userId: Types.ObjectId) => {
  const docs = await NotificationRepository.findUnseenEventProgress(userId, new Date(Date.now() - CATCH_UP_WINDOW_MS));
  if (docs.length === 0) return [];

  const eventIds = Array.from(new Set(docs.map((doc) => String((doc.content as { eventId: string }).eventId))));
  const eligible = await AcademicEventModel.find({
    _id: { $in: eventIds },
    status: { $in: CATCH_UP_EVENT_STATUSES },
    $or: [{ memberIds: userId }, { organizerIds: userId }],
  })
    .select("_id")
    .lean();
  const eligibleIds = new Set(eligible.map((event) => String(event._id)));

  return docs
    .filter((doc) => eligibleIds.has(String((doc.content as { eventId: string }).eventId)))
    .map((doc) => {
      const content = doc.content as { eventId: string; eventName: string; metadata: Record<string, unknown> };
      return {
        id: String(doc._id),
        eventId: content.eventId,
        eventName: content.eventName,
        createdAt: doc.createdAt,
        ...content.metadata,
      };
    });
};

export const markEventProgressSeen = (userId: Types.ObjectId, eventId: string, progressKeys: string[]) =>
  NotificationRepository.markEventProgressSeen(userId, eventId, progressKeys);
