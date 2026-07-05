import { Worker } from "bullmq";
import { getBullMQRedisConnection } from "@resources/database/redis/redis.connection";
import { sendAccountReactivationRequestEmailProcessor } from "./accountReactivationRequest.mail.processor";

export const sendAccountReactivationRequestEmailWorker = async () => {
    const connection = await getBullMQRedisConnection();

    const worker = new Worker(
        "send-account-reactivation-request-email",
        sendAccountReactivationRequestEmailProcessor,
        { connection, concurrency: 5 },
    );

    worker.on("completed", (job) => {
        console.log(`✅ Job de email de solicitação de reativação concluído (ID: ${job.id})`);
    });

    worker.on("failed", (job, err) => {
        console.error(`❌ Job de email de solicitação de reativação falhou (ID: ${job?.id}):`, err);
    });
};
