import { Queue } from "bullmq";
import { getBullMQRedisConnection } from "@resources/database/redis/redis.connection";

export const GENERATE_REPORT_QUEUE_NAME = "generate-report";

// `persist` não é persistido no documento Report (RDN §15 — ReportGenerateRequest.persist
// só existe no request) — viaja só pelo job pro worker decidir upload R2 vs. storage temporário.
export type GenerateReportJobData = { reportId: string; persist: boolean };

let queue: Queue | null = null;

const getGenerateReportQueue = () => {
    if (!queue) {
        queue = new Queue(GENERATE_REPORT_QUEUE_NAME, { connection: getBullMQRedisConnection() });
    }
    return queue;
};

/** Enfileirado por `generateReportService` — ad-hoc ou scheduled (RDN spec técnica §5). */
export const enqueueGenerateReportJob = async (reportId: string, persist: boolean) => {
    const q = getGenerateReportQueue();
    await q.add(
        "generate-report",
        { reportId, persist } as GenerateReportJobData,
        { removeOnComplete: true, removeOnFail: false },
    );
};
