import { Queue } from "bullmq";
import { createMaintenanceQueue, type SchedulerOptions } from "@resources/queues/queueFactory";

const CLEANUP_QUEUE_NAME = "cleanup-orphan-temp-images";

let queue: Queue | null = null;

const getCleanupQueue = () => {
  if (!queue) {
    queue = createMaintenanceQueue(CLEANUP_QUEUE_NAME);
  }
  return queue;
};

export const scheduleCleanupOrphanTempImagesJob = async ({ quiet = false }: SchedulerOptions = {}) => {
  const q = getCleanupQueue();

  await q.upsertJobScheduler("cleanup-orphan-temp-daily", {
    pattern: "0 3 * * *", // 03:00 UTC diariamente
  });

  if (!quiet) console.log(
    "🕐 (bullmq) Job de limpeza de imagens temporárias agendado para 03:00 UTC diariamente.",
  );
};
