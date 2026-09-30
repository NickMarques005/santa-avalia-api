import { Worker } from "bullmq";
import { getBullMQRedisConnection } from "@resources/database/redis/redis.connection";
import { trackWorker } from "@resources/queues/workers/workerRegistry";
import { EVENT_LIFECYCLE_RECONCILER_QUEUE_NAME, scheduleEventLifecycleReconciler } from "./eventLifecycleReconciler.job";
import { eventLifecycleReconcilerProcessor } from "./eventLifecycleReconciler.processor";

export const eventLifecycleReconcilerWorker = async () => {
    const worker = new Worker(EVENT_LIFECYCLE_RECONCILER_QUEUE_NAME, eventLifecycleReconcilerProcessor, {
        connection: getBullMQRedisConnection(),
        concurrency: 1,
    });

    trackWorker(worker);

    worker.on("failed", (job, err) => {
        console.error(`❌ (event-lifecycle-reconciler) Tick falhou (job ${job?.id}):`, err);
    });

    await scheduleEventLifecycleReconciler();

    // Não espera o primeiro tick do scheduler: no boot já varre o que venceu enquanto a API esteve fora.
    eventLifecycleReconcilerProcessor().catch((err) => {
        console.error("❌ (event-lifecycle-reconciler) Varredura inicial falhou:", err);
    });
};
