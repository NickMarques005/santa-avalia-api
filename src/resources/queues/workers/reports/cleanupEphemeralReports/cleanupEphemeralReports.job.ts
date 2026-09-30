import { Queue } from "bullmq";
import { createMaintenanceQueue, type SchedulerOptions } from "@resources/queues/queueFactory";

export const CLEANUP_EPHEMERAL_REPORTS_QUEUE_NAME = "cleanup-ephemeral-reports";

let queue: Queue | null = null;

const getQueue = () => {
    if (!queue) {
        queue = createMaintenanceQueue(CLEANUP_EPHEMERAL_REPORTS_QUEUE_NAME);
    }
    return queue;
};

/** A cada hora — RDN Relatórios §13. */
export const scheduleCleanupEphemeralReportsJob = async ({ quiet = false }: SchedulerOptions = {}) => {
    const q = getQueue();
    await q.upsertJobScheduler("cleanup-ephemeral-reports-hourly", { pattern: "0 * * * *" });
    if (!quiet) console.log("🕐 (bullmq) Job de limpeza de relatórios efêmeros agendado a cada hora.");
};
