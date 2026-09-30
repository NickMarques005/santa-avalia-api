import { Queue } from "bullmq";
import { createMaintenanceQueue, type SchedulerOptions } from "@resources/queues/queueFactory";

export const CHECK_REPORT_SCHEDULES_QUEUE_NAME = "check-report-schedules";

let queue: Queue | null = null;

const getCheckReportSchedulesQueue = () => {
    if (!queue) {
        queue = createMaintenanceQueue(CHECK_REPORT_SCHEDULES_QUEUE_NAME);
    }
    return queue;
};

/** A cada 5 min — RDN Relatórios §9. */
export const scheduleCheckReportSchedulesJob = async ({ quiet = false }: SchedulerOptions = {}) => {
    const q = getCheckReportSchedulesQueue();
    await q.upsertJobScheduler("check-report-schedules-tick", { pattern: "*/5 * * * *" });
    if (!quiet) console.log("🕐 (bullmq) Job de verificação de agendamentos de relatório agendado a cada 5 min.");
};
