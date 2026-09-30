import { Worker } from "bullmq";
import { getBullMQRedisConnection } from "@resources/database/redis/redis.connection";
import { checkReportSchedulesProcessor } from "./checkReportSchedules.processor";
import { CHECK_REPORT_SCHEDULES_QUEUE_NAME, scheduleCheckReportSchedulesJob } from "./checkReportSchedules.job";
import { trackWorker } from "@resources/queues/workers/workerRegistry";

export const checkReportSchedulesWorker = async () => {
    const worker = new Worker(CHECK_REPORT_SCHEDULES_QUEUE_NAME, checkReportSchedulesProcessor, {
        connection: getBullMQRedisConnection(),
        concurrency: 1,
    });

    trackWorker(worker);

    worker.on("failed", (job, err) => {
        console.error(`❌ (reports) Falha na verificação de agendamentos (job ${job?.id}):`, err);
    });

    await scheduleCheckReportSchedulesJob();
};
