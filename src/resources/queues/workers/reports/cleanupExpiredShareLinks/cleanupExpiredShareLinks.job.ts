import { Queue } from "bullmq";
import { getBullMQRedisConnection } from "@resources/database/redis/redis.connection";

export const CLEANUP_EXPIRED_SHARE_LINKS_QUEUE_NAME = "cleanup-expired-share-links";

let queue: Queue | null = null;

const getQueue = () => {
    if (!queue) {
        queue = new Queue(CLEANUP_EXPIRED_SHARE_LINKS_QUEUE_NAME, { connection: getBullMQRedisConnection() });
    }
    return queue;
};

/** Diariamente — RDN Relatórios §13. */
export const scheduleCleanupExpiredShareLinksJob = async () => {
    const q = getQueue();
    await q.upsertJobScheduler("cleanup-expired-share-links-daily", { pattern: "30 4 * * *" });
    console.log("🕐 (bullmq) Job de limpeza de magic links expirados agendado diariamente.");
};
