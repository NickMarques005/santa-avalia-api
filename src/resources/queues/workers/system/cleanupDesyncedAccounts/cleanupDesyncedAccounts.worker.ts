import { Worker } from "bullmq";
import { getBullMQRedisConnection } from "@resources/database/redis/redis.connection";
import { cleanupDesyncedAccountsProcessor } from "./cleanupDesyncedAccounts.processor";
import { scheduleCleanupDesyncedAccountsJob } from "./cleanupDesyncedAccounts.job";
import { trackWorker } from "@resources/queues/workers/workerRegistry";

const CLEANUP_QUEUE_NAME = "cleanup-desynced-accounts";

export const cleanupDesyncedAccountsWorker = async () => {
  const connection = getBullMQRedisConnection();

  const worker = new Worker(
    CLEANUP_QUEUE_NAME,
    cleanupDesyncedAccountsProcessor,
    {
      connection,
      concurrency: 1,
    },
  );

  trackWorker(worker);

  worker.on("completed", (job) => {
    console.log(`✅ (cleanup-desynced) Job de reconciliação concluído (ID: ${job.id})`);
  });

  worker.on("failed", (job, err) => {
    console.error(`❌ (cleanup-desynced) Job de reconciliação falhou (ID: ${job?.id}):`, err);
  });

  await scheduleCleanupDesyncedAccountsJob();
};
