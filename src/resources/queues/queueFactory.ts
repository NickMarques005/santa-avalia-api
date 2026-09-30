import { JobsOptions, Queue, QueueOptions } from "bullmq";
import { getBullMQRedisConnection } from "@resources/database/redis/redis.connection";

/**
 * Fábrica ÚNICA de filas BullMQ do app. Existe por um motivo de memória: o BullMQ, por padrão, guarda TODO job
 * concluído/falho para sempre. Os 9 schedulers repetíveis (ex.: `check-report-schedules`, a cada 5 min) geram
 * ~340 jobs/dia de ~1 KB — num Redis de 30 MB com `noeviction` isso enche em poucos meses e aí publicar
 * evento, notificar e gerar relatório passam a falhar com OOM. Toda fila nasce aqui, já com retenção limitada.
 */

const HOUR_S = 60 * 60;
const DAY_S = 24 * HOUR_S;

/** Retenção padrão de qualquer fila: concluídos por 1 h (máx. 100), falhos por 7 dias (máx. 200). */
export const DEFAULT_JOB_RETENTION = {
  removeOnComplete: { age: HOUR_S, count: 100 },
  removeOnFail: { age: 7 * DAY_S, count: 200 },
} as const satisfies Pick<JobsOptions, "removeOnComplete" | "removeOnFail">;

/**
 * Jobs de manutenção repetíveis (limpezas, `check-report-schedules`): poucos resultados guardados e 3 tentativas
 * — o `read ECONNRESET` que derrubou 5 execuções em 55 dias vira retry em vez de falha.
 */
export const MAINTENANCE_JOB_OPTIONS = {
  attempts: 3,
  backoff: { type: "exponential", delay: 5_000 },
  removeOnComplete: { age: HOUR_S, count: 20 },
  removeOnFail: { age: 7 * DAY_S, count: 50 },
} as const satisfies JobsOptions;

/** Opções aceitas pelos `scheduleXJob` — `quiet` evita logar toda vez que o watchdog reafirma o scheduler. */
export interface SchedulerOptions {
  quiet?: boolean;
}

const registry = new Map<string, Queue>();

/**
 * Cria (ou reaproveita) a fila `name` com a retenção padrão. `defaultJobOptions` também vale para os jobs
 * gerados por `upsertJobScheduler` (o BullMQ os mescla ao template do scheduler).
 */
export const createQueue = (name: string, options: Omit<QueueOptions, "connection"> = {}): Queue => {
  const existing = registry.get(name);
  if (existing) return existing;

  const queue = new Queue(name, {
    ...options,
    connection: getBullMQRedisConnection(),
    defaultJobOptions: { ...DEFAULT_JOB_RETENTION, ...options.defaultJobOptions },
  });
  registry.set(name, queue);
  return queue;
};

/** Fila de manutenção repetível: retenção enxuta + retry (ver `MAINTENANCE_JOB_OPTIONS`). */
export const createMaintenanceQueue = (name: string): Queue =>
  createQueue(name, { defaultJobOptions: MAINTENANCE_JOB_OPTIONS });

export const getRegisteredQueues = (): Queue[] => Array.from(registry.values());
