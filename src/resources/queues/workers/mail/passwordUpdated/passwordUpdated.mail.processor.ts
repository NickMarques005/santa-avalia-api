import { Job } from "bullmq";
import { passwordUpdatedMailService } from "@resources/mail";

export const sendPasswordUpdatedEmailProcessor = async (job: Job) => {
    const { name, email } = job.data.payload;
    await passwordUpdatedMailService({ name, email });
};
