import { getBullMQRedisConnection } from "@resources/database/redis/redis.connection";
import { Queue } from "bullmq";

let queue: Queue | null = null;

export const getSendAccountDeactivatedEmailQueue = async () => {
    if (!queue) {
        const connection = await getBullMQRedisConnection();
        queue = new Queue("send-account-deactivated-email", { connection });
    }
    return queue;
};

export const addAccountDeactivatedEmailJob = async (data: {
    name: string;
    email: string;
}) => {
    const q = await getSendAccountDeactivatedEmailQueue();
    await q.add("send-account-deactivated-email", data, {
        attempts: 3,
        backoff: { type: "exponential", delay: 5000 },
        removeOnComplete: true,
        removeOnFail: true,
    });
};
