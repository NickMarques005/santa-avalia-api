import { Job } from "bullmq";
import { eventJoinRequestMailService } from "@resources/mail";

export const sendEventJoinRequestEmailProcessor = async (job: Job) => {
  const { organizerName, organizerEmail, requesterName, eventName, respondUrl } = job.data.payload;
  await eventJoinRequestMailService({ organizerName, organizerEmail, requesterName, eventName, respondUrl });
};
