import { getBullMQRedisConnection } from "@resources/database/redis/redis.connection";
import { Queue } from "bullmq";

let queue: Queue | null = null;

export const getEventInviteEmailQueue = async () => {
  if (!queue) {
    const connection = await getBullMQRedisConnection();
    queue = new Queue("send-event-invite-email", { connection });
  }
  return queue;
};

export interface EventInviteEmailJobData {
  name: string;
  email: string;
  eventName: string;
  invitedByName: string;
  respondUrl: string;
}

export const addEventInviteEmailJob = async (data: EventInviteEmailJobData) => {
  const q = await getEventInviteEmailQueue();
  await q.add("send-event-invite-email", data, {
    attempts: 3,
    backoff: { type: "exponential", delay: 5000 },
    removeOnComplete: true,
    removeOnFail: true,
  });
};
