import { Job, Worker } from "bullmq";
import { getBullMQRedisConnection } from "@resources/database/redis/redis.connection";
import { TRANSACTIONAL_EMAIL_QUEUE_NAME } from "./transactionalEmail.job";
import { TransactionalEmailJobData, TransactionalEmailType } from "./transactionalEmail.types";
import { sendAccountVerificationEmailProcessor } from "../accountVerification/accountVerification.mail.processor";
import { sendWelcomeUserEmailProcessor } from "../welcomeUser/welcomeUser.mail.processor";
import { sendResetPasswordEmailProcessor } from "../resetPassword/resetPassword.mail.processor";
import { sendAccountDeactivatedEmailProcessor } from "../accountDeactivated/accountDeactivated.mail.processor";
import { sendAccountRestoredEmailProcessor } from "../accountRestored/accountRestored.mail.processor";
import { sendPasswordUpdatedEmailProcessor } from "../passwordUpdated/passwordUpdated.mail.processor";
import { sendAccountReactivationLinkEmailProcessor } from "../accountReactivationLink/accountReactivationLink.mail.processor";
import { sendAccountReactivationRequestEmailProcessor } from "../accountReactivationRequest/accountReactivationRequest.mail.processor";
import { sendEventInviteEmailProcessor } from "../eventInvite/eventInvite.mail.processor";
import { sendExternalEvaluatorInviteEmailProcessor } from "../externalEvaluatorInvite/externalEvaluatorInvite.mail.processor";
import { sendEmail } from "@resources/mail/base/sendMail";
import { sendEventJoinRequestEmailProcessor } from "../eventJoinRequest/eventJoinRequest.mail.processor";
import { sendRequestRejectedEmailProcessor } from "../requestRejected/requestRejected.mail.processor";
import { trackWorker } from "@resources/queues/workers/workerRegistry";

// Dispatcher: cada processor já sabe extrair seus próprios campos de job.data.payload
const emailProcessors: Record<TransactionalEmailType, (job: Job) => Promise<void>> = {
  "account-verification": sendAccountVerificationEmailProcessor,
  "welcome-user": sendWelcomeUserEmailProcessor,
  "reset-password": sendResetPasswordEmailProcessor,
  "account-deactivated": sendAccountDeactivatedEmailProcessor,
  "account-restored": sendAccountRestoredEmailProcessor,
  "password-updated": sendPasswordUpdatedEmailProcessor,
  "account-reactivation-link": sendAccountReactivationLinkEmailProcessor,
  "account-reactivation-request": sendAccountReactivationRequestEmailProcessor,
  "event-invite": sendEventInviteEmailProcessor,
  "external-evaluator-invite": sendExternalEvaluatorInviteEmailProcessor,
  prebuilt: async (job) => {
    const { email, subject, html, replyTo } = job.data.payload;
    await sendEmail({ to: email, subject, html, replyTo });
  },
  "event-join-request": sendEventJoinRequestEmailProcessor,
  "request-rejected": sendRequestRejectedEmailProcessor,
};

export const sendTransactionalEmailWorker = async () => {
  const connection = await getBullMQRedisConnection();

  const worker = new Worker(
    TRANSACTIONAL_EMAIL_QUEUE_NAME,
    async (job: Job<TransactionalEmailJobData>) => {
      const processor = emailProcessors[job.data.type];
      if (!processor) throw new Error(`Processor não encontrado para tipo de email: ${job.data.type}`);
      return processor(job);
    },
    { connection, concurrency: 20 },
  );

  trackWorker(worker);

  worker.on("completed", (job) => {
    console.log(`✅ Email (${job.data.type}) enviado (ID: ${job.id})`);
  });

  worker.on("failed", (job, err) => {
    console.error(`❌ Email (${job?.data.type}) falhou (ID: ${job?.id}):`, err);
  });
};
