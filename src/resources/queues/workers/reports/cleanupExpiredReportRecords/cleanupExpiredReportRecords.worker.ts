import { Worker } from "bullmq";
import { getBullMQRedisConnection } from "@resources/database/redis/redis.connection";
import { cleanupExpiredReportRecordsProcessor } from "./cleanupExpiredReportRecords.processor";
import { trackWorker } from "@resources/queues/workers/workerRegistry";
import {
    CLEANUP_EXPIRED_REPORT_RECORDS_QUEUE_NAME,
    scheduleCleanupExpiredReportRecordsJob,
} from "./cleanupExpiredReportRecords.job";

export const cleanupExpiredReportRecordsWorker = async () => {
    const worker = new Worker(CLEANUP_EXPIRED_REPORT_RECORDS_QUEUE_NAME, cleanupExpiredReportRecordsProcessor, {
        connection: getBullMQRedisConnection(),
        concurrency: 1,
    });

    trackWorker(worker);

    worker.on("failed", (job, err) => {
        console.error(`❌ (reports) Falha na limpeza de registros expirados (job ${job?.id}):`, err);
    });

    await scheduleCleanupExpiredReportRecordsJob();
};
