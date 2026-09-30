import { Queue } from "bullmq";
import { createMaintenanceQueue, type SchedulerOptions } from "@resources/queues/queueFactory";

export const CLEANUP_EXPIRED_REPORT_RECORDS_QUEUE_NAME = "cleanup-expired-report-records";

let queue: Queue | null = null;

const getQueue = () => {
    if (!queue) {
        queue = createMaintenanceQueue(CLEANUP_EXPIRED_REPORT_RECORDS_QUEUE_NAME);
    }
    return queue;
};

/** Diariamente às 04:00 UTC — RDN Relatórios §13. */
export const scheduleCleanupExpiredReportRecordsJob = async ({ quiet = false }: SchedulerOptions = {}) => {
    const q = getQueue();
    await q.upsertJobScheduler("cleanup-expired-report-records-daily", { pattern: "0 4 * * *" });
    if (!quiet) console.log("🕐 (bullmq) Job de limpeza de registros de relatório expirados agendado para 04:00 UTC diariamente.");
};
