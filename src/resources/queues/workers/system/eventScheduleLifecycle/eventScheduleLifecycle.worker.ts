import { Worker } from "bullmq";
import { getBullMQRedisConnection } from "@resources/database/redis/redis.connection";
import { trackWorker } from "@resources/queues/workers/workerRegistry";
import { EventTransitionService } from "@domains/events/services/eventTransition.service";
import { EVENT_SCHEDULE_LIFECYCLE_QUEUE_NAME, EventLifecycleJobData } from "./eventScheduleLifecycle.job";
import { eventScheduleLifecycleProcessor } from "./eventScheduleLifecycle.processor";

export const eventScheduleLifecycleWorker = async () => {
  const connection = await getBullMQRedisConnection();

  const worker = new Worker<EventLifecycleJobData>(EVENT_SCHEDULE_LIFECYCLE_QUEUE_NAME, eventScheduleLifecycleProcessor, {
    connection,
    concurrency: 5,
  });

  trackWorker(worker);

  worker.on("completed", (job) => {
    console.log(`✅ (event-schedule-lifecycle) Job "${job.name}" concluído (ID: ${job.id})`);
  });

  worker.on("failed", (job, err) => {
    console.error(`❌ (event-schedule-lifecycle) Job "${job?.name}" falhou (ID: ${job?.id}, tentativa ${job?.attemptsMade}):`, err);

    // Só a ÚLTIMA tentativa de start/end vira "falha da transição" (marca o evento, avisa o organizador #13);
    // as anteriores são retry normal do BullMQ. O reconciliador continua tentando depois, com backoff.
    if (!job) return;
    const exhausted = job.attemptsMade >= (job.opts.attempts ?? 1);
    const kind = job.name === "event-start" ? "start" : job.name === "event-end" ? "complete" : null;
    if (!exhausted || !kind) return;

    EventTransitionService.recordTransitionFailure(job.data.eventId, kind, err).catch((recordErr) => {
      console.error("❌ (event-schedule-lifecycle) Falha ao registrar a falha da transição:", recordErr);
    });
  });
};
