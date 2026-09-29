import { Queue } from "bullmq";
import { getBullMQRedisConnection } from "@resources/database/redis/redis.connection";

const CLEANUP_QUEUE_NAME = "cleanup-desynced-accounts";

let queue: Queue | null = null;

const getCleanupQueue = () => {
  if (!queue) {
    queue = new Queue(CLEANUP_QUEUE_NAME, {
      connection: getBullMQRedisConnection(),
    });
  }
  return queue;
};

export const scheduleCleanupDesyncedAccountsJob = async () => {
  const q = getCleanupQueue();

  await q.upsertJobScheduler("cleanup-desynced-accounts-daily", {
    pattern: "0 5 * * *", // 05:00 UTC diariamente
  });

  console.log(
    "🕐 (bullmq) Job de reconciliação Firebase/Mongo agendado para 05:00 UTC diariamente.",
  );
};
