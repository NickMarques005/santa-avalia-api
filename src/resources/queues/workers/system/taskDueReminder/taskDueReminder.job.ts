import { getBullMQRedisConnection } from "@resources/database/redis/redis.connection";
import { Queue } from "bullmq";

export const TASK_DUE_REMINDER_QUEUE_NAME = "task-due-reminder";

export type TaskDueJobData = { taskId: string };

let queue: Queue | null = null;

/**
 * Fila do lembrete de prazo de Task (RDN de Tasks) — job delayed único,
 * disparado em `dueDate`, com `jobId` determinístico para permitir
 * reagendar/cancelar (mesmo padrão de eventScheduleLifecycle.job.ts).
 */
export const getTaskDueReminderQueue = async () => {
  if (!queue) {
    const connection = await getBullMQRedisConnection();
    queue = new Queue(TASK_DUE_REMINDER_QUEUE_NAME, { connection });
  }
  return queue;
};

const delayUntil = (runAt: Date) => Math.max(0, runAt.getTime() - Date.now());

const taskDueJobId = (taskId: string) => `task-due:${taskId}`;

/**
 * Reagendar = sempre remove o job existente antes de adicionar de novo —
 * BullMQ não atualiza o delay de um job com `jobId` já em espera.
 */
export const scheduleTaskDueJob = async (taskId: string, dueDate: Date) => {
  const q = await getTaskDueReminderQueue();
  const jobId = taskDueJobId(taskId);
  await q.remove(jobId);
  await q.add(
    "task-due",
    { taskId } as TaskDueJobData,
    {
      jobId,
      delay: delayUntil(dueDate),
      removeOnComplete: true,
      removeOnFail: false,
    },
  );
};

export const cancelTaskDueJob = async (taskId: string) => {
  const q = await getTaskDueReminderQueue();
  await q.remove(taskDueJobId(taskId));
};
