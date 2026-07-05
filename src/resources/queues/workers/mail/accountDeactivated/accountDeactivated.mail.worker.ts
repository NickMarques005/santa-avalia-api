import { Worker } from "bullmq";
import { getBullMQRedisConnection } from "@resources/database/redis/redis.connection";
import { sendAccountDeactivatedEmailProcessor } from "./accountDeactivated.mail.processor";

export const sendAccountDeactivatedEmailWorker = async () => {
    const connection = await getBullMQRedisConnection();

    const worker = new Worker(
        "send-account-deactivated-email",
        sendAccountDeactivatedEmailProcessor,
        { connection, concurrency: 5 },
    );

    worker.on("completed", (job) => {
        console.log(`✅ Job de email de conta desativada concluído (ID: ${job.id})`);
    });

    worker.on("failed", (job, err) => {
        console.error(`❌ Job de email de conta desativada falhou (ID: ${job?.id}):`, err);
    });
};
