import { Job } from "bullmq";
import { adminSystemService } from "@domains/admin/services/adminSystem.service";

export const sampleSystemHealthProcessor = async (_job: Job) => {
  await adminSystemService.recordHealthSample();
};
