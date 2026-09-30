import { Queue } from "bullmq";
import { getBullMQRedisConnection } from "@resources/database/redis/redis.connection";
import type { PushPayload } from "@domains/pushDevices/services/pushSender.service";

export type PushNotificationJobData = {
  /** ObjectId do usuário destinatário (string). */
  userId: string;
  payload: PushPayload;
};

let queue: Queue | null = null;

export const getPushNotificationQueue = async () => {
  if (!queue) {
    const connection = await getBullMQRedisConnection();
    queue = new Queue("send-push", { connection });
  }
  return queue;
};

/**
 * `jobId` opcional = dedupe: BullMQ ignora um add com jobId já existente
 * (enquanto o job anterior ainda estiver retido). Use para lembretes/eventos
 * que podem ser disparados 2× (retry, reconciliador).
 */
export const addPushNotificationJob = async (data: PushNotificationJobData, options: { jobId?: string } = {}) => {
  const q = await getPushNotificationQueue();
  await q.add("send-push", data, {
    jobId: options.jobId,
    attempts: 3,
    backoff: { type: "exponential", delay: 5000 },
    removeOnComplete: { age: 60 * 60, count: 1000 },
    removeOnFail: { age: 7 * 24 * 60 * 60 },
  });
};
