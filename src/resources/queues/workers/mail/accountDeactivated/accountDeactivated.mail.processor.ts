import { Job } from "bullmq";
import { accountDeactivatedMailService } from "@resources/mail";

export const sendAccountDeactivatedEmailProcessor = async (job: Job) => {
    const { name, email } = job.data.payload;
    await accountDeactivatedMailService({ name, email });
};
