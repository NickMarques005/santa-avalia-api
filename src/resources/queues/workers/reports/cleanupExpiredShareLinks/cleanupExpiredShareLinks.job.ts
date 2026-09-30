import { Queue } from "bullmq";
import { createMaintenanceQueue, type SchedulerOptions } from "@resources/queues/queueFactory";

export const CLEANUP_EXPIRED_SHARE_LINKS_QUEUE_NAME = "cleanup-expired-share-links";

let queue: Queue | null = null;

const getQueue = () => {
    if (!queue) {
        queue = createMaintenanceQueue(CLEANUP_EXPIRED_SHARE_LINKS_QUEUE_NAME);
    }
    return queue;
};

/** Diariamente — RDN Relatórios §13. */
export const scheduleCleanupExpiredShareLinksJob = async ({ quiet = false }: SchedulerOptions = {}) => {
    const q = getQueue();
    await q.upsertJobScheduler("cleanup-expired-share-links-daily", { pattern: "30 4 * * *" });
    if (!quiet) console.log("🕐 (bullmq) Job de limpeza de magic links expirados agendado diariamente.");
};
