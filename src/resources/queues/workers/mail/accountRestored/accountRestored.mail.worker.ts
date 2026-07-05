import { Worker } from "bullmq";
import { getBullMQRedisConnection } from "@resources/database/redis/redis.connection";
import { sendAccountRestoredEmailProcessor } from "./accountRestored.mail.processor";

export const sendAccountRestoredEmailWorker = async () => {
    const connection = await getBullMQRedisConnection();

    const worker = new Worker(
        "send-account-restored-email",
        sendAccountRestoredEmailProcessor,
        { connection, concurrency: 5 },
    );

    worker.on("completed", (job) => {
        console.log(`✅ Job de email de conta restaurada concluído (ID: ${job.id})`);
    });

    worker.on("failed", (job, err) => {
        console.error(`❌ Job de email de conta restaurada falhou (ID: ${job?.id}):`, err);
    });
};
