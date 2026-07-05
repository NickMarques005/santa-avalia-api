import { getBullMQRedisConnection } from "@resources/database/redis/redis.connection";
import { Queue } from "bullmq";

let queue: Queue | null = null;

export const getSendRequestRejectedEmailQueue = async () => {
    if (!queue) {
        const connection = await getBullMQRedisConnection();
        queue = new Queue("send-request-rejected-email", { connection });
    }
    return queue;
};

export const addRequestRejectedEmailJob = async (data: {
    name: string;
    email: string;
    requestTitle: string;
    rejectionReason: string;
}) => {
    const q = await getSendRequestRejectedEmailQueue();
    await q.add("send-request-rejected-email", data, {
        attempts: 3,
        backoff: { type: "exponential", delay: 5000 },
        removeOnComplete: true,
        removeOnFail: true,
    });
};
