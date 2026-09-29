import { Queue } from "bullmq";
import { getBullMQRedisConnection } from "@resources/database/redis/redis.connection";

export const CLEANUP_EPHEMERAL_REPORTS_QUEUE_NAME = "cleanup-ephemeral-reports";

let queue: Queue | null = null;

const getQueue = () => {
    if (!queue) {
        queue = new Queue(CLEANUP_EPHEMERAL_REPORTS_QUEUE_NAME, { connection: getBullMQRedisConnection() });
    }
    return queue;
};

/** A cada hora — RDN Relatórios §13. */
export const scheduleCleanupEphemeralReportsJob = async () => {
    const q = getQueue();
    await q.upsertJobScheduler("cleanup-ephemeral-reports-hourly", { pattern: "0 * * * *" });
    console.log("🕐 (bullmq) Job de limpeza de relatórios efêmeros agendado a cada hora.");
};
