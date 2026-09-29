import { Job } from "bullmq";
import * as reportRepo from "@domains/reports/repositories/report.repository";
import { reportStorageService } from "@resources/storage/services/reportStorage.service";

/** TTL de 1h vencido (status "ready") → deleta arquivo temporário do R2, marca "expired" (RDN §13). */
export const cleanupEphemeralReportsProcessor = async (_job: Job) => {
    const expired = await reportRepo.findExpiredEphemeralReports(new Date());

    for (const report of expired) {
        try {
            if (report.storageKey) {
                await reportStorageService.deleteReportFile(report.storageKey);
            }
            await reportRepo.updateReportStatus(String(report._id), { status: "expired" });
        } catch (err) {
            console.error(`(reports) Falha ao limpar relatório efêmero ${report._id}:`, err);
        }
    }
};
