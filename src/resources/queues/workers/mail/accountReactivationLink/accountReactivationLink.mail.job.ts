import { getBullMQRedisConnection } from "@resources/database/redis/redis.connection";
import { Queue } from "bullmq";

let queue: Queue | null = null;

export const getSendAccountReactivationLinkEmailQueue = async () => {
    if (!queue) {
        const connection = await getBullMQRedisConnection();
        queue = new Queue("send-account-reactivation-link-email", { connection });
    }
    return queue;
};

export const addAccountReactivationLinkEmailJob = async (data: {
    name: string;
    email: string;
    reactivationLink: string;
}) => {
    const q = await getSendAccountReactivationLinkEmailQueue();
    await q.add("send-account-reactivation-link-email", data, {
        attempts: 3,
        backoff: { type: "exponential", delay: 5000 },
        removeOnComplete: true,
        removeOnFail: true,
    });
};
