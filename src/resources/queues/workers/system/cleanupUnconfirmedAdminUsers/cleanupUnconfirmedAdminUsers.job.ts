import { Queue } from "bullmq";
import { createMaintenanceQueue, type SchedulerOptions } from "@resources/queues/queueFactory";

const CLEANUP_QUEUE_NAME = "cleanup-unconfirmed-admin-users";

let queue: Queue | null = null;

const getCleanupQueue = () => {
  if (!queue) {
    queue = createMaintenanceQueue(CLEANUP_QUEUE_NAME);
  }
  return queue;
};

export const scheduleCleanupUnconfirmedAdminUsersJob = async ({ quiet = false }: SchedulerOptions = {}) => {
  const q = getCleanupQueue();

  await q.upsertJobScheduler("cleanup-unconfirmed-admin-users-daily", {
    pattern: "0 4 * * *", // 04:00 UTC diariamente
  });

  if (!quiet) console.log(
    "🕐 (bullmq) Job de limpeza de contas admin não confirmadas agendado para 04:00 UTC diariamente.",
  );
};
