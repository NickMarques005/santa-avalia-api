import { Queue } from "bullmq";
import { getBullMQRedisConnection } from "@resources/database/redis/redis.connection";

export const EVENT_LIFECYCLE_RECONCILER_QUEUE_NAME = "event-lifecycle-reconciler";

/** Intervalo do reconciliador: é também a precisão máxima do ciclo de vida se o Redis perder os jobs delayed. */
export const EVENT_LIFECYCLE_RECONCILER_INTERVAL_MS = 60_000;

let queue: Queue | null = null;

const getReconcilerQueue = () => {
    if (!queue) {
        queue = new Queue(EVENT_LIFECYCLE_RECONCILER_QUEUE_NAME, { connection: getBullMQRedisConnection() });
    }
    return queue;
};

/**
 * `upsertJobScheduler` é idempotente e vive no Redis: todas as instâncias da API chamam isto no boot e
 * continua existindo UM scheduler só (um tick por intervalo, não um por instância).
 */
export const scheduleEventLifecycleReconciler = async () => {
    const q = getReconcilerQueue();
    await q.upsertJobScheduler(
        "event-lifecycle-reconcile",
        { every: EVENT_LIFECYCLE_RECONCILER_INTERVAL_MS },
        {
            name: "reconcile",
            data: {},
            opts: { removeOnComplete: { count: 3 }, removeOnFail: { count: 20 } },
        },
    );
    console.log("🕐 (bullmq) Reconciliador do ciclo de vida de eventos agendado a cada 60 s.");
};
