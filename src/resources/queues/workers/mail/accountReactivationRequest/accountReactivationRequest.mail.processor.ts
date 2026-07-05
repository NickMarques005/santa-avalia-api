import { Job } from "bullmq";
import { accountReactivationRequestMailService } from "@resources/mail";

export const sendAccountReactivationRequestEmailProcessor = async (job: Job) => {
    const { name, email } = job.data;
    await accountReactivationRequestMailService({ name, email });
};
