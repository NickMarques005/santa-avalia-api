import { Worker } from "bullmq";
import { getBullMQRedisConnection } from "@resources/database/redis/redis.connection";
import { notificationProcessor } from "./notification.processor";

export const notificationWorker = async () => {
  const connection = await getBullMQRedisConnection();

  const worker = new Worker("send-notification", notificationProcessor, {
    connection,
    concurrency: 10,
  });

  worker.on("completed", (job) => {
    console.log(`✅ Notificação enviada (ID: ${job.id})`);
  });

  worker.on("failed", (job, err) => {
    console.error(`❌ Falha ao enviar notificação (ID: ${job?.id}):`, err);
  });
};
