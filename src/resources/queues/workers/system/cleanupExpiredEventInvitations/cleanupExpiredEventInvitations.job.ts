import { Queue } from "bullmq";
import { createMaintenanceQueue, type SchedulerOptions } from "@resources/queues/queueFactory";

const CLEANUP_QUEUE_NAME = "cleanup-expired-event-invitations";

let queue: Queue | null = null;

const getCleanupQueue = () => {
  if (!queue) {
    queue = createMaintenanceQueue(CLEANUP_QUEUE_NAME);
  }
  return queue;
};

export const scheduleCleanupExpiredEventInvitationsJob = async ({ quiet = false }: SchedulerOptions = {}) => {
  const q = getCleanupQueue();

  await q.upsertJobScheduler("cleanup-expired-event-invitations-hourly", {
    pattern: "0 * * * *", // a cada hora, no minuto 0
  });

  if (!quiet) console.log(
    "🕐 (bullmq) Job de limpeza de convites de evento expirados agendado para rodar a cada hora.",
  );
};
