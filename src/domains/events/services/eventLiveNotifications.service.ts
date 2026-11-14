import { NotificationService } from "@domains/notifications/services/notification.service";
import { getEventWithMembers } from "../helpers/loadEventWithMembers.helper";
import { canViewAllLiveEvaluations } from "../helpers/eventLive.helper";

/**
 * Avisos do ANDAMENTO do evento (política `live_event_update`, `liveOnly`): vão só para quem enxerga o andamento de todos
 * os avaliadores (organizadores e quem gerencia avaliações/recursos — a mesma regra dos alertas do live) e só aparecem no
 * painel "Notificações do Evento" do live, nunca na lista global. Quem gerou o fato não recebe o próprio aviso.
 * Best-effort: o fato já aconteceu, então falha aqui nunca derruba (nem repete) quem chamou.
 */
export interface LiveEventNotificationDraft {
  subType: "evaluation_started" | "evaluation_no_show" | "evaluation_no_show_undone" | "all_evaluations_completed" | "session_started" | "session_completed";
  title: string;
  message: string;
  /** Idempotência por fato (ex.: uma vez por avaliação iniciada). */
  dedupeKey?: string;
}

export const notifyLiveEvent = async (
  eventId: string,
  draft: LiveEventNotificationDraft,
  opts: { excludeUserId?: string | null } = {},
): Promise<void> => {
  try {
    const event = await getEventWithMembers(eventId);
    if (!event || event.status !== "in_progress") return;

    const recipients = (event.members ?? [])
      .filter((member) => member.uid && canViewAllLiveEvaluations(event, member.uid))
      .map((member) => member.id)
      .filter((id) => id && id !== (opts.excludeUserId ?? ""));

    const results = await Promise.allSettled(
      Array.from(new Set(recipients)).map((userId) =>
        NotificationService.dispatchNotification({
          userId,
          type: "event",
          trigger: "live_event_update",
          subType: draft.subType,
          title: draft.title,
          message: draft.message,
          dedupeKey: draft.dedupeKey,
          content: { eventId: event.id, eventName: event.name },
        }),
      ),
    );
    const failed = results.filter((result) => result.status === "rejected").length;
    if (failed > 0) console.error(`(eventLiveNotifications) ${failed}/${results.length} avisos "${draft.subType}" não foram enfileirados.`);
  } catch (err) {
    console.error("(eventLiveNotifications) Falha ao avisar o andamento do evento:", err);
  }
};
