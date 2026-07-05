import { Queue } from "bullmq";
import { getBullMQRedisConnection } from "@resources/database/redis/redis.connection";

const CLEANUP_QUEUE_NAME = "cleanup-orphan-temp-images";

let queue: Queue | null = null;

const getCleanupQueue = () => {
  if (!queue) {
    queue = new Queue(CLEANUP_QUEUE_NAME, {
      connection: getBullMQRedisConnection(),
    });
  }
  return queue;
};

export const scheduleCleanupOrphanTempImagesJob = async () => {
  const q = getCleanupQueue();

  await q.upsertJobScheduler("cleanup-orphan-temp-daily", {
    pattern: "0 3 * * *", // 03:00 UTC diariamente
  });

  console.log(
    "🕐 (bullmq) Job de limpeza de imagens temporárias agendado para 03:00 UTC diariamente.",
  );
};
