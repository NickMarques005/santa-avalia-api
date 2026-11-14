import { Job } from "bullmq";
import { Types } from "mongoose";
import { NotificationModel } from "@domains/notifications/models/notification.model";
import { formatNotifications } from "@utils/helpers/format/formatNotification.helper";
import { getSocketIO } from "@resources/socket";
import { NOTIFICATION_REQUIRES_ACTION } from "@app-types/features/notification/notification.types";
import { recordUserActivity } from "@domains/activities/services/userActivity.service";
import type { UserActivityEntity } from "@app-types/features/activity/activity.types";
import { NotificationJobData } from "./notification.job";
import {
  NOTIFICATION_POLICY,
  resolveNotificationTrigger,
} from "@domains/notifications/policy/notificationPolicy";
import { resolveDeliveryChannels } from "@domains/notificationPreferences/services/notificationPreference.service";
import { addPushNotificationJob } from "./push/pushNotification.job";
import { stripInlineMarkup } from "@utils/helpers/format/inlineMarkup.helper";
import { NotificationService } from "@domains/notifications/services/notification.service";

/** Categoria da política → tipo da UserActivity (mesmo vocabulário de scope das EventActivity). */
const USER_ACTIVITY_ENTITY_BY_CATEGORY: Record<string, UserActivityEntity["type"]> = {
  event: "event-info",
  invitation: "event-info",
  evaluation: "evaluation",
  results: "report",
  task: "task",
  account: "user",
};

export const notificationProcessor =async (job: Job<NotificationJobData>) => {
  const { userId, title, message, type, content, subType } = job.data;

  // Ponto único de política: gatilho → canais permitidos ∩ preferências do usuário.
  const trigger = job.data.trigger ?? resolveNotificationTrigger(type, content);
  const policy = NOTIFICATION_POLICY[trigger];
  const channels = await resolveDeliveryChannels(userId, trigger);

  // Usuário desligou o in-app desta categoria: nada é persistido (e, por consequência, nem push).
  if (!channels.inApp) return;

  const notification = await NotificationModel.create({
    userId: new Types.ObjectId(userId),
    title,
    message,
    type,
    content,
    // Deriva do mapa central em vez de depender de cada call site passar o
    // campo — antes disso, requiresAction nascia sempre false mesmo para
    // tipos marcados true (ex: event_invitation nunca ficava "não lida até agir").
    requiresAction: NOTIFICATION_REQUIRES_ACTION[type] ?? false,
    liveOnly: "liveOnly" in policy && policy.liveOnly === true,
    trigger,
    new: true,
  });

  try {
    const io = getSocketIO();
    const [formatted] = await NotificationService.withMedia(formatNotifications([notification.toObject()]));
    // Nome do evento alinhado ao que o front escuta (`notification:new`) — antes
    // emitia "receiveNotification", que ninguém ouvia (contador não subia ao vivo).
    io.to(`notifications_${userId}`).emit("notification:new", formatted);
  } catch {
    // Socket not initialized or user offline — notification persisted, delivery skipped
  }

  // Avisos do andamento do evento são de alto volume e ficam só no painel do evento: sem UserActivity, sem push.
  if ("liveOnly" in policy && policy.liveOnly) return;

  // Toda notificação é, por definição, um fato da esfera pessoal do
  // destinatário — mesmo choke-point que já cobre form/event/solicitation/
  // update/account/event_invitation/event_entry_request/task, sem precisar
  // instrumentar cada domínio individualmente (RDN de Activity §UserActivity).
  try {
    const isTaskAssigned = type === "task" && (content as any)?.kind === "assigned";
    // Quem originou, quando o conteúdo carrega (sem ator = vem do sistema, nunca "da própria conta").
    const c = content as any;
    const sender = c?.actor ?? c?.assignedBy ?? c?.invitedBy ?? c?.requestedBy ?? c?.sender;

    await recordUserActivity({
      userId,
      kind: isTaskAssigned ? "user-task-assigned" : "user-notification-received",
      // Corpo explicativo como mensagem; o título vira o rótulo do card.
      message: message?.trim() || title,
      entity: { type: USER_ACTIVITY_ENTITY_BY_CATEGORY[policy.category] ?? "notification", label: title },
      actor: sender?.id && sender?.name ? { id: sender.id, name: sender.name, avatarUrl: sender.avatarUrl } : undefined,
    });
  } catch (err) {
    console.error("(notificationProcessor) Falha ao registrar activity:", err);
  }

  // Push só DEPOIS de persistir: o clique abre `/app/notificacoes/abrir/:id` e precisa do id.
  // Falha aqui não pode relançar — o retry do job recriaria a notificação (duplicada).
  if (channels.push) {
    try {
      await addPushNotificationJob({
        userId,
        payload: {
          title,
          body: message ? stripInlineMarkup(message) : message,
          notificationId: String(notification._id),
          type,
          subType,
          // Mesma tag substitui a anterior no navegador (lembretes repetidos, retries).
          tag: job.data.dedupeKey ?? String(notification._id),
          priority: policy.priority === "P0" ? "high" : "normal",
          ttlSeconds: "pushTtlSeconds" in policy ? policy.pushTtlSeconds : undefined,
        },
      });
    } catch (err) {
      console.error("(notificationProcessor) Falha ao enfileirar push:", err);
    }
  }
};
