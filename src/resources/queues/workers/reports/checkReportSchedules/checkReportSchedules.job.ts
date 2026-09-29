import { Queue } from "bullmq";
import { getBullMQRedisConnection } from "@resources/database/redis/redis.connection";

export const CHECK_REPORT_SCHEDULES_QUEUE_NAME = "check-report-schedules";

let queue: Queue | null = null;

const getCheckReportSchedulesQueue = () => {
    if (!queue) {
        queue = new Queue(CHECK_REPORT_SCHEDULES_QUEUE_NAME, { connection: getBullMQRedisConnection() });
    }
    return queue;
};

/** A cada 5 min — RDN Relatórios §9. */
export const scheduleCheckReportSchedulesJob = async () => {
    const q = getCheckReportSchedulesQueue();
    await q.upsertJobScheduler("check-report-schedules-tick", { pattern: "*/5 * * * *" });
    console.log("🕐 (bullmq) Job de verificação de agendamentos de relatório agendado a cada 5 min.");
};
