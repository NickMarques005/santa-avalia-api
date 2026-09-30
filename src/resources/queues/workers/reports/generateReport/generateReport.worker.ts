import { Worker } from "bullmq";
import { getBullMQRedisConnection } from "@resources/database/redis/redis.connection";
import { generateReportProcessor } from "./generateReport.processor";
import { GENERATE_REPORT_QUEUE_NAME } from "./generateReport.job";
import { trackWorker } from "@resources/queues/workers/workerRegistry";

export const generateReportWorker = async () => {
    const worker = new Worker(GENERATE_REPORT_QUEUE_NAME, generateReportProcessor, {
        connection: getBullMQRedisConnection(),
        concurrency: 2,
    });

    trackWorker(worker);

    worker.on("completed", (job) => {
        console.log(`✅ (reports) Relatório gerado (job ${job.id})`);
    });

    worker.on("failed", (job, err) => {
        console.error(`❌ (reports) Falha ao gerar relatório (job ${job?.id}):`, err);
    });
};
