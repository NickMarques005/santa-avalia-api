import { getBullMQRedisConnection } from "@resources/database/redis/redis.connection";
import { Queue } from "bullmq";

export const EVENT_SCHEDULE_LIFECYCLE_QUEUE_NAME = "event-schedule-lifecycle";

export type EventStartJobData = { eventId: string };
export type EventEndJobData = { eventId: string };

let queue: Queue | null = null;

/**
 * Fila dos jobs delayed que transicionam evento/Occurrence automaticamente
 * no horário certo — RDN 3.5 (Fase 6a). Só nascem via `publishEventService`,
 * nunca agendados fixos no boot (diferente das filas de limpeza recorrente).
 */
export const getEventScheduleLifecycleQueue = async () => {
  if (!queue) {
    const connection = await getBullMQRedisConnection();
    queue = new Queue(EVENT_SCHEDULE_LIFECYCLE_QUEUE_NAME, { connection });
  }
  return queue;
};

const delayUntil = (runAt: Date) => Math.max(0, runAt.getTime() - Date.now());

export const scheduleEventStartJob = async (eventId: string, runAt: Date) => {
  const q = await getEventScheduleLifecycleQueue();
  await q.add(
    "event-start",
    { eventId } as EventStartJobData,
    {
      jobId: `event-start:${eventId}`,
      delay: delayUntil(runAt),
      removeOnComplete: true,
      removeOnFail: false,
    },
  );
};

export const scheduleEventEndJob = async (eventId: string, runAt: Date) => {
  const q = await getEventScheduleLifecycleQueue();
  await q.add(
    "event-end",
    { eventId } as EventEndJobData,
    {
      jobId: `event-end:${eventId}`,
      delay: delayUntil(runAt),
      removeOnComplete: true,
      removeOnFail: false,
    },
  );
};

export const cancelEventLifecycleJobs = async (eventId: string) => {
  const q = await getEventScheduleLifecycleQueue();
  await Promise.all([
    q.remove(`event-start:${eventId}`),
    q.remove(`event-end:${eventId}`),
  ]);
};
