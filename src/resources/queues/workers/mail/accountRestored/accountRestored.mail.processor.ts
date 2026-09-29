import { Job } from "bullmq";
import { accountRestoredMailService } from "@resources/mail";

export const sendAccountRestoredEmailProcessor = async (job: Job) => {
    const { name, email } = job.data.payload;
    await accountRestoredMailService({ name, email });
};
