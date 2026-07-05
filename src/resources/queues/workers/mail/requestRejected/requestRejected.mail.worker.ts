import { Worker } from "bullmq";
import { getBullMQRedisConnection } from "@resources/database/redis/redis.connection";
import { sendRequestRejectedEmailProcessor } from "./requestRejected.mail.processor";

export const sendRequestRejectedEmailWorker = async () => {
    const connection = await getBullMQRedisConnection();

    const worker = new Worker(
        "send-request-rejected-email",
        sendRequestRejectedEmailProcessor,
        { connection, concurrency: 5 },
    );

    worker.on("completed", (job) => {
        console.log(`✅ Job de email de solicitação recusada concluído (ID: ${job.id})`);
    });

    worker.on("failed", (job, err) => {
        console.error(`❌ Job de email de solicitação recusada falhou (ID: ${job?.id}):`, err);
    });
};
