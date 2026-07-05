import { Job } from "bullmq";
import { requestRejectedMailService } from "@resources/mail";

export const sendRequestRejectedEmailProcessor = async (job: Job) => {
    const { name, email, requestTitle, rejectionReason } = job.data;
    await requestRejectedMailService({ name, email, requestTitle, rejectionReason });
};
