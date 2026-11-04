import { Job } from "bullmq";
import * as reportRepo from "@domains/reports/repositories/report.repository";
import { releaseReportLogo } from "@domains/reports/helpers/reportLogoAssets.helper";

/** Registros `expired` há mais de 30 dias → deleta documento (RDN §13). */
export const cleanupExpiredReportRecordsProcessor = async (_job: Job) => {
    const cutoff = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
    const stale = await reportRepo.findStaleExpiredReports(cutoff);
    if (stale.length === 0) return;

    await reportRepo.deleteReportsByIds(stale.map((r: any) => r._id));
    await Promise.all(stale.map((r: any) => releaseReportLogo(r.appearance)));
    console.log(`🧹 (reports) ${stale.length} registro(s) de relatório expirado(s) removido(s).`);
};
