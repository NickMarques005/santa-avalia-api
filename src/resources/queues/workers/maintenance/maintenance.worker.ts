import { Worker } from "bullmq";
import { getBullMQRedisConnection } from "@resources/database/redis/redis.connection";
import { trackWorker } from "@resources/queues/workers/workerRegistry";
import { ensureRepeatableSchedulers } from "@resources/queues/repeatableSchedulers";
import { MAINTENANCE_QUEUE_NAME, maintenanceProcessor } from "./maintenance.tasks";

/**
 * Concorrência > 1 para uma limpeza demorada não atrasar as tarefas de minuto em minuto. Paralelismo não custa
 * conexão extra: o Worker usa uma única conexão bloqueante independentemente da concorrência.
 */
const MAINTENANCE_CONCURRENCY = 4;

export const maintenanceWorker = async () => {
  const worker = new Worker(MAINTENANCE_QUEUE_NAME, maintenanceProcessor, {
    connection: getBullMQRedisConnection(),
    concurrency: MAINTENANCE_CONCURRENCY,
  });

  trackWorker(worker);

  worker.on("failed", (job, err) => {
    console.error(`❌ (maintenance) Tarefa "${job?.name}" falhou (ID: ${job?.id}):`, err);
  });

  await ensureRepeatableSchedulers();
};
