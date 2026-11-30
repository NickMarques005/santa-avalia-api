import { NotificationData, NotificationType } from "@app-types/features/notification/notification.types";
import { INotification } from "@domains/notifications/models/notification.model.types";
import {
  NotificationTrigger,
  resolveNotificationGroup,
  resolveNotificationTrigger,
} from "@domains/notifications/policy/notificationPolicy";

const INVITE_NOTIFICATION_TYPES = new Set(["event_invitation", "event_entry_request"]);
const TERMINAL_INVITE_STATUSES = new Set(["accepted", "rejected", "cancelled"]);

/**
 * Convite/solicitação resolvido (inviteStatus terminal) nunca tem ação
 * pendente — recalculado aqui, no único lugar por onde toda notificação
 * passa antes de sair da API (lista e push via socket), pra não depender do
 * write-path (resolveInvitationNotifications) ter alcançado 100% dos
 * registros: corrida entre requests, notificação criada antes desse campo
 * existir, etc.
 */
function resolveRequiresAction(n: INotification): boolean {
  if (INVITE_NOTIFICATION_TYPES.has(n.type)) {
    const inviteStatus = (n.content as { inviteStatus?: string })?.inviteStatus;
    if (inviteStatus && TERMINAL_INVITE_STATUSES.has(inviteStatus)) return false;
  }
  return n.requiresAction ?? false;
}

/**
 * Transforma uma notificação persistida (INotification) no shape de resposta da API (NotificationData).
 */
export const formatNotifications = <
  T extends NotificationType = NotificationType
>(
  notifications: INotification<T>[]
): NotificationData<T>[] => {
  return notifications.map((n) => {
    const trigger = (n.trigger as NotificationTrigger | undefined) ?? resolveNotificationTrigger(n.type, n.content);
    return {
      id: n._id?.toString() ?? "",
      title: n.title,
      message: n.message,
      read: n.read,
      readAt: n.readAt ? n.readAt.toISOString() : null,
      requiresAction: resolveRequiresAction(n),
      ...(n.liveOnly ? { liveOnly: true } : {}),
      properties: {
        type: n.type,
        content: n.content,
      },
      trigger,
      group: resolveNotificationGroup(trigger),
      createdAt: n.createdAt.toISOString(),
      updatedAt: n.updatedAt?.toISOString(),
    };
  });
};