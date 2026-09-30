import { Queue } from "bullmq";
import { createMaintenanceQueue, type SchedulerOptions } from "@resources/queues/queueFactory";

const CLEANUP_QUEUE_NAME = "cleanup-pending-deletion-assets";

let queue: Queue | null = null;

const getCleanupQueue = () => {
  if (!queue) {
    queue = createMaintenanceQueue(CLEANUP_QUEUE_NAME);
  }
  return queue;
};

export const scheduleCleanupPendingDeletionAssetsJob = async ({ quiet = false }: SchedulerOptions = {}) => {
  const q = getCleanupQueue();

  await q.upsertJobScheduler("cleanup-pending-deletion-assets-daily", {
    // 04:00 UTC diariamente — 1h depois do job de temp/ (cleanupOrphanTempImages),
    // pra não sobrepor duas varreduras pesadas na API do storage ao mesmo tempo.
    pattern: "0 4 * * *",
  });

  if (!quiet) console.log(
    "🕐 (bullmq) Job de limpeza de assets pending_deletion agendado para 04:00 UTC diariamente.",
  );
};
