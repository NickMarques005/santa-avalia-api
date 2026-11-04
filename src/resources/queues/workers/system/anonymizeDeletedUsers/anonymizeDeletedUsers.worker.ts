import { Worker } from "bullmq";
import { getBullMQRedisConnection } from "@resources/database/redis/redis.connection";
import { anonymizeDeletedUsersProcessor } from "./anonymizeDeletedUsers.processor";
import { scheduleAnonymizeDeletedUsersJob } from "./anonymizeDeletedUsers.job";
import { trackWorker } from "@resources/queues/workers/workerRegistry";

const QUEUE_NAME = "anonymize-deleted-users";

export const anonymizeDeletedUsersWorker = async () => {
  const worker = new Worker(QUEUE_NAME, anonymizeDeletedUsersProcessor, {
    connection: getBullMQRedisConnection(),
    concurrency: 1,
  });

  trackWorker(worker);

  worker.on("completed", (job) => {
    console.log(`✅ (anonymize-users) Job concluído (ID: ${job.id})`);
  });

  worker.on("failed", (job, err) => {
    console.error(`❌ (anonymize-users) Job falhou (ID: ${job?.id}):`, err);
  });

  await scheduleAnonymizeDeletedUsersJob();
};
