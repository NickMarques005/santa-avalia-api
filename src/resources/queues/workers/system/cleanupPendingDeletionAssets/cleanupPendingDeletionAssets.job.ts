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

  // O id mantém "-daily" para o upsert atualizar o scheduler existente (um id novo deixaria o antigo órfão no Redis).
  await q.upsertJobScheduler("cleanup-pending-deletion-assets-daily", {
    // De hora em hora: vídeos têm janela de graça de 1h (ver processor); imagens seguem em 7 dias. A consulta usa o
    // índice { status, pending_deletion_at } e é barata quando não há candidatos.
    pattern: "0 * * * *",
  });

  if (!quiet) console.log(
    "🕐 (bullmq) Job de limpeza de assets pending_deletion agendado de hora em hora.",
  );
};
