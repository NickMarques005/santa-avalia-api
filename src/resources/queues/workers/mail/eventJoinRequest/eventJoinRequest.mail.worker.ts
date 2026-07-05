import { Worker } from "bullmq";
import { getBullMQRedisConnection } from "@resources/database/redis/redis.connection";
import { sendEventJoinRequestEmailProcessor } from "./eventJoinRequest.mail.processor";

export const sendEventJoinRequestEmailWorker = async () => {
  const connection = await getBullMQRedisConnection();

  const worker = new Worker("send-event-join-request-email", sendEventJoinRequestEmailProcessor, {
    connection,
    concurrency: 5,
  });

  worker.on("completed", (job) => {
    console.log(`✅ Job de email de solicitação de entrada concluído (ID: ${job.id})`);
  });

  worker.on("failed", (job, err) => {
    console.error(`❌ Job de email de solicitação de entrada falhou (ID: ${job?.id}):`, err);
  });
};
