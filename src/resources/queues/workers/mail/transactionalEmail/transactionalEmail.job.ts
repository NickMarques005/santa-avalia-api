import { createQueue } from "@resources/queues/queueFactory";
import { Queue } from "bullmq";
import { TransactionalEmailJobData } from "./transactionalEmail.types";

export const TRANSACTIONAL_EMAIL_QUEUE_NAME = "send-transactional-email";

let queue: Queue | null = null;

export const getTransactionalEmailQueue = async () => {
  if (!queue) {
    queue = createQueue(TRANSACTIONAL_EMAIL_QUEUE_NAME);
  }
  return queue;
};

export const addTransactionalEmailJob = async (data: TransactionalEmailJobData) => {
  const q = await getTransactionalEmailQueue();
  await q.add(TRANSACTIONAL_EMAIL_QUEUE_NAME, data, {
    attempts: 3,
    backoff: { type: "exponential", delay: 5000 },
    removeOnComplete: true,
    removeOnFail: true,
  });
};
