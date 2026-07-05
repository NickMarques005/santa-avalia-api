import { getBullMQRedisConnection } from "@resources/database/redis/redis.connection";
import { Queue } from "bullmq";

let queue: Queue | null = null;

export const getEventJoinRequestEmailQueue = async () => {
  if (!queue) {
    const connection = await getBullMQRedisConnection();
    queue = new Queue("send-event-join-request-email", { connection });
  }
  return queue;
};

export interface EventJoinRequestEmailJobData {
  organizerName: string;
  organizerEmail: string;
  requesterName: string;
  eventName: string;
  respondUrl: string;
}

export const addEventJoinRequestEmailJob = async (data: EventJoinRequestEmailJobData) => {
  const q = await getEventJoinRequestEmailQueue();
  await q.add("send-event-join-request-email", data, {
    attempts: 3,
    backoff: { type: "exponential", delay: 5000 },
    removeOnComplete: true,
    removeOnFail: true,
  });
};
