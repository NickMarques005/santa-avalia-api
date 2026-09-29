import { Queue } from "bullmq";
import { getBullMQRedisConnection } from "@resources/database/redis/redis.connection";

const CLEANUP_QUEUE_NAME = "cleanup-unconfirmed-admin-users";

let queue: Queue | null = null;

const getCleanupQueue = () => {
  if (!queue) {
    queue = new Queue(CLEANUP_QUEUE_NAME, {
      connection: getBullMQRedisConnection(),
    });
  }
  return queue;
};

export const scheduleCleanupUnconfirmedAdminUsersJob = async () => {
  const q = getCleanupQueue();

  await q.upsertJobScheduler("cleanup-unconfirmed-admin-users-daily", {
    pattern: "0 4 * * *", // 04:00 UTC diariamente
  });

  console.log(
    "🕐 (bullmq) Job de limpeza de contas admin não confirmadas agendado para 04:00 UTC diariamente.",
  );
};
