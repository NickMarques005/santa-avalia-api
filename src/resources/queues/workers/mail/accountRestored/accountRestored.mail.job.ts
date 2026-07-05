import { getBullMQRedisConnection } from "@resources/database/redis/redis.connection";
import { Queue } from "bullmq";

let queue: Queue | null = null;

export const getSendAccountRestoredEmailQueue = async () => {
    if (!queue) {
        const connection = await getBullMQRedisConnection();
        queue = new Queue("send-account-restored-email", { connection });
    }
    return queue;
};

export const addAccountRestoredEmailJob = async (data: {
    name: string;
    email: string;
}) => {
    const q = await getSendAccountRestoredEmailQueue();
    await q.add("send-account-restored-email", data, {
        attempts: 3,
        backoff: { type: "exponential", delay: 5000 },
        removeOnComplete: true,
        removeOnFail: true,
    });
};
