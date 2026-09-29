import { Worker } from "bullmq";
import { getBullMQRedisConnection } from "@resources/database/redis/redis.connection";
import { cleanupExpiredEventInvitationsProcessor } from "./cleanupExpiredEventInvitations.processor";
import { scheduleCleanupExpiredEventInvitationsJob } from "./cleanupExpiredEventInvitations.job";

const CLEANUP_QUEUE_NAME = "cleanup-expired-event-invitations";

export const cleanupExpiredEventInvitationsWorker = async () => {
  const connection = getBullMQRedisConnection();

  const worker = new Worker(
    CLEANUP_QUEUE_NAME,
    cleanupExpiredEventInvitationsProcessor,
    {
      connection,
      concurrency: 1,
    },
  );

  worker.on("completed", (job) => {
    console.log(`✅ (cleanup-event-invitations) Job de limpeza concluído (ID: ${job.id})`);
  });

  worker.on("failed", (job, err) => {
    console.error(`❌ (cleanup-event-invitations) Job de limpeza falhou (ID: ${job?.id}):`, err);
  });

  await scheduleCleanupExpiredEventInvitationsJob();
};
