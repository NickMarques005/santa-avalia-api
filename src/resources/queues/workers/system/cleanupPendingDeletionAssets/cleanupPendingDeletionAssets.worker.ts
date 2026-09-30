import { Worker } from "bullmq";
import { getBullMQRedisConnection } from "@resources/database/redis/redis.connection";
import { cleanupPendingDeletionAssetsProcessor } from "./cleanupPendingDeletionAssets.processor";
import { scheduleCleanupPendingDeletionAssetsJob } from "./cleanupPendingDeletionAssets.job";
import { trackWorker } from "@resources/queues/workers/workerRegistry";

const CLEANUP_QUEUE_NAME = "cleanup-pending-deletion-assets";

export const cleanupPendingDeletionAssetsWorker = async () => {
  const connection = getBullMQRedisConnection();

  const worker = new Worker(
    CLEANUP_QUEUE_NAME,
    cleanupPendingDeletionAssetsProcessor,
    {
      connection,
      concurrency: 1,
    },
  );

  trackWorker(worker);

  worker.on("completed", (job) => {
    console.log(`✅ (cleanup) Job de limpeza de assets concluído (ID: ${job.id})`);
  });

  worker.on("failed", (job, err) => {
    console.error(`❌ (cleanup) Job de limpeza de assets falhou (ID: ${job?.id}):`, err);
  });

  await scheduleCleanupPendingDeletionAssetsJob();
};
