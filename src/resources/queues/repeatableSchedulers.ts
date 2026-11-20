import { Queue } from "bullmq";
import { getBullMQRedisConnection } from "@resources/database/redis/redis.connection";
import { createMaintenanceQueue, type SchedulerOptions } from "@resources/queues/queueFactory";
import { MAINTENANCE_QUEUE_NAME, MAINTENANCE_TASKS, RETIRED_MAINTENANCE_TASKS } from "./workers/maintenance/maintenance.tasks";

/**
 * Os schedulers das tarefas de manutenção vivem no Redis. Se ele zerar com a API no ar, somem e nada os recria até
 * o próximo boot — por isso, além do boot do worker, o loop de manutenção os reafirma periodicamente.
 * `upsertJobScheduler` é idempotente: repetir a chamada não duplica nenhuma execução.
 */
export const ensureRepeatableSchedulers = async ({ quiet = false }: SchedulerOptions = {}): Promise<number> => {
  const queue = createMaintenanceQueue(MAINTENANCE_QUEUE_NAME);
  let ensured = 0;
  for (const task of MAINTENANCE_TASKS) {
    try {
      await queue.upsertJobScheduler(task.name, { pattern: task.pattern }, { name: task.name });
      ensured++;
    } catch (err) {
      console.error(`❌ (schedulers) Falha ao reafirmar "${task.name}":`, err);
    }
  }
  // Scheduler de tarefa aposentada seguiria enfileirando jobs que o worker recusa ("tarefa desconhecida").
  for (const name of RETIRED_MAINTENANCE_TASKS) {
    await queue.removeJobScheduler(name).catch((err) => console.error(`❌ (schedulers) Falha ao remover "${name}":`, err));
  }
  if (!quiet) console.log(`🕐 (bullmq) ${ensured}/${MAINTENANCE_TASKS.length} tarefas de manutenção agendadas.`);
  return ensured;
};

/**
 * Filas que deixaram de ter worker: o reconciliador do ciclo de vida (hoje no loop em processo) e as tarefas de
 * manutenção que tinham uma fila cada (hoje na fila `maintenance`). Um scheduler remanescente nelas continuaria
 * enfileirando jobs que ninguém consome, ocupando o Redis.
 */
export const LEGACY_QUEUES = [
  "event-lifecycle-reconciler",
  ...MAINTENANCE_TASKS.map((task) => task.name),
  ...RETIRED_MAINTENANCE_TASKS,
] as const;

/**
 * Remove as filas legadas que ainda existirem. Idempotente e sem escrita quando nenhuma existe. Falha em uma fila
 * não impede as demais; devolve as que foram removidas.
 */
export const removeLegacyQueues = async (): Promise<string[]> => {
  const connection = getBullMQRedisConnection();
  const removed: string[] = [];

  for (const name of LEGACY_QUEUES) {
    try {
      if (!(await connection.exists(`bull:${name}:meta`, `bull:${name}:repeat`))) continue;

      const queue = new Queue(name, { connection });
      try {
        await queue.obliterate({ force: true });
      } finally {
        await queue.close();
      }
      removed.push(name);
    } catch (err) {
      console.error(`❌ (bullmq) Falha ao remover a fila legada "${name}":`, err);
    }
  }

  if (removed.length) console.log(`🧹 (bullmq) Filas legadas removidas: ${removed.join(", ")}.`);
  return removed;
};
