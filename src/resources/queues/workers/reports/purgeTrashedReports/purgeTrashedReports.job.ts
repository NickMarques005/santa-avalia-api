import { Queue } from "bullmq";
import { createMaintenanceQueue, type SchedulerOptions } from "@resources/queues/queueFactory";

export const PURGE_TRASHED_REPORTS_QUEUE_NAME = "purge-trashed-reports";

let queue: Queue | null = null;

const getQueue = () => {
    if (!queue) {
        queue = createMaintenanceQueue(PURGE_TRASHED_REPORTS_QUEUE_NAME);
    }
    return queue;
};

/** Diariamente às 05:00 UTC — apaga de vez os relatórios que passaram da retenção da lixeira. */
export const schedulePurgeTrashedReportsJob = async ({ quiet = false }: SchedulerOptions = {}) => {
    const q = getQueue();
    await q.upsertJobScheduler("purge-trashed-reports-daily", { pattern: "0 5 * * *" });
    if (!quiet) console.log("🕐 (bullmq) Job de purga da lixeira de relatórios agendado para 05:00 UTC diariamente.");
};
