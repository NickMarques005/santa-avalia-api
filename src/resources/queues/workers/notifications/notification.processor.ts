import { Job } from "bullmq";
import { Types } from "mongoose";
import { NotificationModel } from "@domains/notifications/models/notification.model";
import { formatNotifications } from "@utils/helpers/format/formatNotification.helper";
import { getSocketIO } from "@resources/socket";
import { NOTIFICATION_REQUIRES_ACTION } from "@app-types/features/notification/notification.types";
import { recordUserActivity } from "@domains/activities/services/userActivity.service";
import { NotificationJobData } from "./notification.job";

export const notificationProcessor = async (job: Job<NotificationJobData>) => {
  const { userId, title, message, type, content } = job.data;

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
    new: true,
  });

  try {
    const io = getSocketIO();
    const [formatted] = formatNotifications([notification.toObject()]);
    io.to(`notifications_${userId}`).emit("receiveNotification", formatted);
  } catch {
    // Socket not initialized or user offline — notification persisted, delivery skipped
  }

  // Toda notificação é, por definição, um fato da esfera pessoal do
  // destinatário — mesmo choke-point que já cobre form/event/solicitation/
  // update/account/event_invitation/event_entry_request/task, sem precisar
  // instrumentar cada domínio individualmente (RDN de Activity §UserActivity).
  try {
    const isTaskAssigned = type === "task" && (content as any)?.kind === "assigned";
    const assignedBy = isTaskAssigned ? (content as any)?.assignedBy : undefined;

    await recordUserActivity({
      userId,
      kind: isTaskAssigned ? "user-task-assigned" : "user-notification-received",
      message: title,
      entity: { type: "notification", label: title },
      actor: assignedBy ? { id: assignedBy.id, name: assignedBy.name, avatarUrl: assignedBy.avatarUrl } : undefined,
    });
  } catch (err) {
    console.error("(notificationProcessor) Falha ao registrar activity:", err);
  }
};
