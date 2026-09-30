import { Queue } from "bullmq";
import { createQueue, DEFAULT_JOB_RETENTION } from "@resources/queues/queueFactory";

export const GENERATE_REPORT_QUEUE_NAME = "generate-report";

// `persist` também é gravado no documento Report (`persistRequested`) — o job o carrega para o worker, mas a
// recuperação de relatórios presos lê do documento quando o job se perdeu.
export type GenerateReportJobData = { reportId: string; persist: boolean };

let queue: Queue | null = null;

const getGenerateReportQueue = () => {
    if (!queue) {
        queue = createQueue(GENERATE_REPORT_QUEUE_NAME);
    }
    return queue;
};

/** `jobId` determinístico: reenfileirar o MESMO relatório não cria um segundo job enquanto o primeiro existir. */
export const generateReportJobId = (reportId: string) => `generate-report:${reportId}`;

/** Enfileirado por `generateReportService` e pela recuperação de relatórios presos — ad-hoc ou scheduled (RDN spec técnica §5). */
export const enqueueGenerateReportJob = async (reportId: string, persist: boolean) => {
    const q = getGenerateReportQueue();
    const jobId = generateReportJobId(reportId);

    // O BullMQ ignora em silêncio um `add` cujo jobId já existe — inclusive de um job JÁ FALHO (retido por 7 dias).
    // Sem isto, reenfileirar depois de uma falha do worker não faria nada.
    const existing = await q.getJob(jobId);
    if (existing) {
        const state = await existing.getState();
        if (state === "failed" || state === "completed") await existing.remove();
    }

    await q.add(
        "generate-report",
        { reportId, persist } as GenerateReportJobData,
        { jobId, removeOnComplete: true, removeOnFail: DEFAULT_JOB_RETENTION.removeOnFail },
    );
};
