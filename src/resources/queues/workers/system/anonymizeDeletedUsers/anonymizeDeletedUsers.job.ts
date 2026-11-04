import { Queue } from "bullmq";
import { createMaintenanceQueue, type SchedulerOptions } from "@resources/queues/queueFactory";

const QUEUE_NAME = "anonymize-deleted-users";

let queue: Queue | null = null;

const getQueue = () => {
  if (!queue) {
    queue = createMaintenanceQueue(QUEUE_NAME);
  }
  return queue;
};

export const scheduleAnonymizeDeletedUsersJob = async ({ quiet = false }: SchedulerOptions = {}) => {
  const q = getQueue();

  await q.upsertJobScheduler("anonymize-deleted-users-daily", {
    pattern: "30 4 * * *", // 04:30 UTC diariamente
  });

  if (!quiet) console.log(
    "🕐 (bullmq) Job de anonimização de contas excluídas agendado para 04:30 UTC diariamente.",
  );
};
