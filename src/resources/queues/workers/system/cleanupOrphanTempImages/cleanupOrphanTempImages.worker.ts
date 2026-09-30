import { Worker } from "bullmq";
import { getBullMQRedisConnection } from "@resources/database/redis/redis.connection";
import { cleanupOrphanTempImagesProcessor } from "./cleanupOrphanTempImages.processor";
import { scheduleCleanupOrphanTempImagesJob } from "./cleanupOrphanTempImages.job";
import { trackWorker } from "@resources/queues/workers/workerRegistry";

const CLEANUP_QUEUE_NAME = "cleanup-orphan-temp-images";

export const cleanupOrphanTempImagesWorker = async () => {
  const connection = getBullMQRedisConnection();

  const worker = new Worker(
    CLEANUP_QUEUE_NAME,
    cleanupOrphanTempImagesProcessor,
    {
      connection,
      concurrency: 1,
    },
  );

  trackWorker(worker);

  worker.on("completed", (job) => {
    console.log(`✅ (cleanup) Job de limpeza concluído (ID: ${job.id})`);
  });

  worker.on("failed", (job, err) => {
    console.error(`❌ (cleanup) Job de limpeza falhou (ID: ${job?.id}):`, err);
  });

  await scheduleCleanupOrphanTempImagesJob();
};
