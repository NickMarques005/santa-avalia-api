import { Worker } from "bullmq";
import { getBullMQRedisConnection } from "@resources/database/redis/redis.connection";
import { purgeTrashedReportsProcessor } from "./purgeTrashedReports.processor";
import { trackWorker } from "@resources/queues/workers/workerRegistry";
import { PURGE_TRASHED_REPORTS_QUEUE_NAME, schedulePurgeTrashedReportsJob } from "./purgeTrashedReports.job";

export const purgeTrashedReportsWorker = async () => {
    const worker = new Worker(PURGE_TRASHED_REPORTS_QUEUE_NAME, purgeTrashedReportsProcessor, {
        connection: getBullMQRedisConnection(),
        concurrency: 1,
    });

    trackWorker(worker);

    worker.on("failed", (job, err) => {
        console.error(`❌ (reports) Falha na purga da lixeira de relatórios (job ${job?.id}):`, err);
    });

    await schedulePurgeTrashedReportsJob();
};
