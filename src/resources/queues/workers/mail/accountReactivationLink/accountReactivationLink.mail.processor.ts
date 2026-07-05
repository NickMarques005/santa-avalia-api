import { Job } from "bullmq";
import { accountReactivationLinkMailService } from "@resources/mail";

export const sendAccountReactivationLinkEmailProcessor = async (job: Job) => {
    const { name, email, reactivationLink } = job.data;
    await accountReactivationLinkMailService({ name, email, reactivationLink });
};
