import { createQueue, DEFAULT_JOB_RETENTION } from "@resources/queues/queueFactory";
import { Queue } from "bullmq";
import { NotificationType, NotificationContentMap } from "@app-types/features/notification/notification.types";
import type { NotificationTrigger } from "@domains/notifications/policy/notificationPolicy";

export type NotificationJobData = {
  userId: string;
  title: string;
  message?: string;
  type: NotificationType;
  content: NotificationContentMap[NotificationType];
  /**
   * Gatilho da política (canais/prioridade/TTL). Opcional: sem ele é deduzido de `type` + `content`
   * (`resolveNotificationTrigger`). Notificações `event` DEVEM passar explícito — o `content` não distingue.
   */
  trigger?: NotificationTrigger;
  /**
   * Idempotência: com a mesma chave (+ destinatário) o BullMQ ignora um segundo `add` enquanto o
   * primeiro job ainda estiver retido — evita notificação duplicada (retry, reconciliador, clique duplo).
   */
  dedupeKey?: string;
  /** Subtipo opcional (ex.: ciclo de vida do evento) repassado ao payload do push. */
  subType?: string;
};

let queue: Queue | null = null;

export const getNotificationQueue = async () => {
  if (!queue) {
    queue = createQueue("send-notification");
  }
  return queue;
};

export const addNotificationJob = async (data: NotificationJobData) => {
  const q = await getNotificationQueue();
  await q.add("send-notification", data, {
    jobId: data.dedupeKey ? `notification:${data.dedupeKey}:${data.userId}` : undefined,
    attempts: 3,
    backoff: { type: "exponential", delay: 3000 },
    removeOnComplete: data.dedupeKey ? { age: 24 * 60 * 60, count: 5000 } : true,
    removeOnFail: DEFAULT_JOB_RETENTION.removeOnFail,
  });
};
