import { Job } from "bullmq";
import { externalEvaluatorInviteMailService } from "@resources/mail";

export const sendExternalEvaluatorInviteEmailProcessor = async (job: Job) => {
  const { name, email, contextName, invitedByName, evaluateUrl } = job.data.payload;
  await externalEvaluatorInviteMailService({ name, email, contextName, invitedByName, evaluateUrl });
};
