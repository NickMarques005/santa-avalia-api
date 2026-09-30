import { Queue } from "bullmq";
import { createMaintenanceQueue, type SchedulerOptions } from "@resources/queues/queueFactory";

const CLEANUP_QUEUE_NAME = "cleanup-desynced-accounts";

let queue: Queue | null = null;

const getCleanupQueue = () => {
  if (!queue) {
    queue = createMaintenanceQueue(CLEANUP_QUEUE_NAME);
  }
  return queue;
};

export const scheduleCleanupDesyncedAccountsJob = async ({ quiet = false }: SchedulerOptions = {}) => {
  const q = getCleanupQueue();

  await q.upsertJobScheduler("cleanup-desynced-accounts-daily", {
    pattern: "0 5 * * *", // 05:00 UTC diariamente
  });

  if (!quiet) console.log(
    "🕐 (bullmq) Job de reconciliação Firebase/Mongo agendado para 05:00 UTC diariamente.",
  );
};
