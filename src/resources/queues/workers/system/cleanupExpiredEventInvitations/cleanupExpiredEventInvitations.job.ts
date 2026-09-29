import { Queue } from "bullmq";
import { getBullMQRedisConnection } from "@resources/database/redis/redis.connection";

const CLEANUP_QUEUE_NAME = "cleanup-expired-event-invitations";

let queue: Queue | null = null;

const getCleanupQueue = () => {
  if (!queue) {
    queue = new Queue(CLEANUP_QUEUE_NAME, {
      connection: getBullMQRedisConnection(),
    });
  }
  return queue;
};

export const scheduleCleanupExpiredEventInvitationsJob = async () => {
  const q = getCleanupQueue();

  await q.upsertJobScheduler("cleanup-expired-event-invitations-hourly", {
    pattern: "0 * * * *", // a cada hora, no minuto 0
  });

  console.log(
    "🕐 (bullmq) Job de limpeza de convites de evento expirados agendado para rodar a cada hora.",
  );
};
