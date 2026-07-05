import { Worker } from "bullmq";
import { getBullMQRedisConnection } from "@resources/database/redis/redis.connection";
import { sendEventInviteEmailProcessor } from "./eventInvite.mail.processor";

export const sendEventInviteEmailWorker = async () => {
  const connection = await getBullMQRedisConnection();

  const worker = new Worker("send-event-invite-email", sendEventInviteEmailProcessor, {
    connection,
    concurrency: 5,
  });

  worker.on("completed", (job) => {
    console.log(`✅ Job de email de convite de evento concluído (ID: ${job.id})`);
  });

  worker.on("failed", (job, err) => {
    console.error(`❌ Job de email de convite de evento falhou (ID: ${job?.id}):`, err);
  });
};
