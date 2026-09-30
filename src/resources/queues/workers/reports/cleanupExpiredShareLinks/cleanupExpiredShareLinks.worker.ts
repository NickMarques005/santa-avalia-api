import { Worker } from "bullmq";
import { getBullMQRedisConnection } from "@resources/database/redis/redis.connection";
import { cleanupExpiredShareLinksProcessor } from "./cleanupExpiredShareLinks.processor";
import { CLEANUP_EXPIRED_SHARE_LINKS_QUEUE_NAME, scheduleCleanupExpiredShareLinksJob } from "./cleanupExpiredShareLinks.job";
import { trackWorker } from "@resources/queues/workers/workerRegistry";

export const cleanupExpiredShareLinksWorker = async () => {
    const worker = new Worker(CLEANUP_EXPIRED_SHARE_LINKS_QUEUE_NAME, cleanupExpiredShareLinksProcessor, {
        connection: getBullMQRedisConnection(),
        concurrency: 1,
    });

    trackWorker(worker);

    worker.on("failed", (job, err) => {
        console.error(`❌ (reports) Falha na limpeza de magic links expirados (job ${job?.id}):`, err);
    });

    await scheduleCleanupExpiredShareLinksJob();
};
