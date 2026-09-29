import { Worker } from "bullmq";
import { getBullMQRedisConnection } from "@resources/database/redis/redis.connection";
import { EVENT_SCHEDULE_LIFECYCLE_QUEUE_NAME } from "./eventScheduleLifecycle.job";
import { eventScheduleLifecycleProcessor } from "./eventScheduleLifecycle.processor";

export const eventScheduleLifecycleWorker = async () => {
  const connection = await getBullMQRedisConnection();

  const worker = new Worker(EVENT_SCHEDULE_LIFECYCLE_QUEUE_NAME, eventScheduleLifecycleProcessor, {
    connection,
    concurrency: 5,
  });

  worker.on("completed", (job) => {
    console.log(`✅ (event-schedule-lifecycle) Job "${job.name}" concluído (ID: ${job.id})`);
  });

  worker.on("failed", (job, err) => {
    console.error(`❌ (event-schedule-lifecycle) Job "${job?.name}" falhou (ID: ${job?.id}):`, err);
  });
};
