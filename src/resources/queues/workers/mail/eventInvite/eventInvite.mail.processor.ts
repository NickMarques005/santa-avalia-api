import { Job } from "bullmq";
import { eventInviteMailService } from "@resources/mail";

export const sendEventInviteEmailProcessor = async (job: Job) => {
  const { name, email, eventName, invitedByName, respondUrl } = job.data.payload;
  await eventInviteMailService({ name, email, eventName, invitedByName, respondUrl });
};
