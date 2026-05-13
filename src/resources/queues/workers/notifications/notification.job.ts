import { getBullMQRedisConnection } from "@resources/database/redis/redis.connection";
import { Queue } from "bullmq";
import { NotificationType, NotificationContentMap } from "@app-types/features/notification/notification.types";

export type NotificationJobData = {
  userId: string;
  title: string;
  message?: string;
  type: NotificationType;
  content: NotificationContentMap[NotificationType];
};

let queue: Queue | null = null;

export const getNotificationQueue = async () => {
  if (!queue) {
    const connection = await getBullMQRedisConnection();
    queue = new Queue("send-notification", { connection });
  }
  return queue;
};

export const addNotificationJob = async (data: NotificationJobData) => {
  const q = await getNotificationQueue();
  await q.add("send-notification", data, {
    attempts: 3,
    backoff: { type: "exponential", delay: 3000 },
    removeOnComplete: true,
    removeOnFail: false,
  });
};
