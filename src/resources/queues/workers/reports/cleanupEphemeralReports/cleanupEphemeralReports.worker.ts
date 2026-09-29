import { Worker } from "bullmq";
import { getBullMQRedisConnection } from "@resources/database/redis/redis.connection";
import { cleanupEphemeralReportsProcessor } from "./cleanupEphemeralReports.processor";
import { CLEANUP_EPHEMERAL_REPORTS_QUEUE_NAME, scheduleCleanupEphemeralReportsJob } from "./cleanupEphemeralReports.job";

export const cleanupEphemeralReportsWorker = async () => {
    const worker = new Worker(CLEANUP_EPHEMERAL_REPORTS_QUEUE_NAME, cleanupEphemeralReportsProcessor, {
        connection: getBullMQRedisConnection(),
        concurrency: 1,
    });

    worker.on("failed", (job, err) => {
        console.error(`❌ (reports) Falha na limpeza de relatórios efêmeros (job ${job?.id}):`, err);
    });

    await scheduleCleanupEphemeralReportsJob();
};
