import { Worker } from "bullmq";
import { getBullMQRedisConnection } from "@resources/database/redis/redis.connection";
import { cleanupUnconfirmedAdminUsersProcessor } from "./cleanupUnconfirmedAdminUsers.processor";
import { scheduleCleanupUnconfirmedAdminUsersJob } from "./cleanupUnconfirmedAdminUsers.job";
import { trackWorker } from "@resources/queues/workers/workerRegistry";

const CLEANUP_QUEUE_NAME = "cleanup-unconfirmed-admin-users";

export const cleanupUnconfirmedAdminUsersWorker = async () => {
  const connection = getBullMQRedisConnection();

  const worker = new Worker(
    CLEANUP_QUEUE_NAME,
    cleanupUnconfirmedAdminUsersProcessor,
    {
      connection,
      concurrency: 1,
    },
  );

  trackWorker(worker);

  worker.on("completed", (job) => {
    console.log(`✅ (cleanup-admin-users) Job de limpeza concluído (ID: ${job.id})`);
  });

  worker.on("failed", (job, err) => {
    console.error(`❌ (cleanup-admin-users) Job de limpeza falhou (ID: ${job?.id}):`, err);
  });

  await scheduleCleanupUnconfirmedAdminUsersJob();
};
