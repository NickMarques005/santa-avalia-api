import { Worker } from "bullmq";
import { getBullMQRedisConnection } from "@resources/database/redis/redis.connection";
import { pushNotificationProcessor } from "./pushNotification.processor";
import { trackWorker } from "@resources/queues/workers/workerRegistry";

export const pushNotificationWorker = async () => {
  const connection = await getBullMQRedisConnection();

  const worker = new Worker("send-push", pushNotificationProcessor, {
    connection,
    concurrency: 10,
  });

  trackWorker(worker);

  worker.on("completed", (job, result) => {
    console.log(`📲 Push processado (ID: ${job.id}) — enviados: ${result?.sent ?? 0}/${result?.attempted ?? 0}`);
  });

  worker.on("failed", (job, err) => {
    console.error(`❌ Falha ao enviar push (ID: ${job?.id}):`, err);
  });
};
