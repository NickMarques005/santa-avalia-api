import { Worker } from "bullmq";
import { getBullMQRedisConnection } from "@resources/database/redis/redis.connection";
import { sendAccountReactivationLinkEmailProcessor } from "./accountReactivationLink.mail.processor";

export const sendAccountReactivationLinkEmailWorker = async () => {
    const connection = await getBullMQRedisConnection();

    const worker = new Worker(
        "send-account-reactivation-link-email",
        sendAccountReactivationLinkEmailProcessor,
        { connection, concurrency: 5 },
    );

    worker.on("completed", (job) => {
        console.log(`✅ Job de email de link de reativação concluído (ID: ${job.id})`);
    });

    worker.on("failed", (job, err) => {
        console.error(`❌ Job de email de link de reativação falhou (ID: ${job?.id}):`, err);
    });
};
