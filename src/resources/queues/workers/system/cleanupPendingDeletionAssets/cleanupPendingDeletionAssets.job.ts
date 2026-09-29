import { Queue } from "bullmq";
import { getBullMQRedisConnection } from "@resources/database/redis/redis.connection";

const CLEANUP_QUEUE_NAME = "cleanup-pending-deletion-assets";

let queue: Queue | null = null;

const getCleanupQueue = () => {
  if (!queue) {
    queue = new Queue(CLEANUP_QUEUE_NAME, {
      connection: getBullMQRedisConnection(),
    });
  }
  return queue;
};

export const scheduleCleanupPendingDeletionAssetsJob = async () => {
  const q = getCleanupQueue();

  await q.upsertJobScheduler("cleanup-pending-deletion-assets-daily", {
    // 04:00 UTC diariamente — 1h depois do job de temp/ (cleanupOrphanTempImages),
    // pra não sobrepor duas varreduras pesadas na API do storage ao mesmo tempo.
    pattern: "0 4 * * *",
  });

  console.log(
    "🕐 (bullmq) Job de limpeza de assets pending_deletion agendado para 04:00 UTC diariamente.",
  );
};
