import { getBullMQRedisConnection } from "@resources/database/redis/redis.connection";
import { Queue } from "bullmq";

let queue: Queue | null = null;

export const getSendAccountReactivationRequestEmailQueue = async () => {
    if (!queue) {
        const connection = await getBullMQRedisConnection();
        queue = new Queue("send-account-reactivation-request-email", { connection });
    }
    return queue;
};

export const addAccountReactivationRequestEmailJob = async (data: {
    name: string;
    email: string;
}) => {
    const q = await getSendAccountReactivationRequestEmailQueue();
    await q.add("send-account-reactivation-request-email", data, {
        attempts: 3,
        backoff: { type: "exponential", delay: 5000 },
        removeOnComplete: true,
        removeOnFail: true,
    });
};
