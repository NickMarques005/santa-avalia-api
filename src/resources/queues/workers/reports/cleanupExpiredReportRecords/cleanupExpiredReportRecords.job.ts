import { Queue } from "bullmq";
import { getBullMQRedisConnection } from "@resources/database/redis/redis.connection";

export const CLEANUP_EXPIRED_REPORT_RECORDS_QUEUE_NAME = "cleanup-expired-report-records";

let queue: Queue | null = null;

const getQueue = () => {
    if (!queue) {
        queue = new Queue(CLEANUP_EXPIRED_REPORT_RECORDS_QUEUE_NAME, { connection: getBullMQRedisConnection() });
    }
    return queue;
};

/** Diariamente às 04:00 UTC — RDN Relatórios §13. */
export const scheduleCleanupExpiredReportRecordsJob = async () => {
    const q = getQueue();
    await q.upsertJobScheduler("cleanup-expired-report-records-daily", { pattern: "0 4 * * *" });
    console.log("🕐 (bullmq) Job de limpeza de registros de relatório expirados agendado para 04:00 UTC diariamente.");
};
