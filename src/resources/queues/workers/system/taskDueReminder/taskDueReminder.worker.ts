import { Worker } from "bullmq";
import { getBullMQRedisConnection } from "@resources/database/redis/redis.connection";
import { TASK_DUE_REMINDER_QUEUE_NAME } from "./taskDueReminder.job";
import { taskDueReminderProcessor } from "./taskDueReminder.processor";
import { trackWorker } from "@resources/queues/workers/workerRegistry";

export const taskDueReminderWorker = async () => {
  const connection = await getBullMQRedisConnection();

  const worker = new Worker(TASK_DUE_REMINDER_QUEUE_NAME, taskDueReminderProcessor, {
    connection,
    concurrency: 5,
  });

  trackWorker(worker);

  worker.on("completed", (job) => {
    console.log(`✅ (task-due-reminder) Job "${job.name}" concluído (ID: ${job.id})`);
  });

  worker.on("failed", (job, err) => {
    console.error(`❌ (task-due-reminder) Job "${job?.name}" falhou (ID: ${job?.id}):`, err);
  });
};
