import { Job } from "bullmq";
import { ReportModel } from "@domains/reports/models/report.model";
import { purgeReports } from "@domains/reports/services/reportPurge.service";
import { REPORT_TRASH_RETENTION_MS } from "@domains/reports/constants/reportTrash.constants";

const BATCH_SIZE = 200;

/** Relatórios na lixeira há mais que a retenção (30 dias) → purga definitiva, em lotes. */
export const purgeTrashedReportsProcessor = async (_job: Job) => {
    const cutoff = new Date(Date.now() - REPORT_TRASH_RETENTION_MS);
    let purged = 0;

    for (;;) {
        const batch = await ReportModel.find({ isDeleted: true, deletedAt: { $lte: cutoff } })
            .select("_id storageKey appearance")
            .limit(BATCH_SIZE)
            .lean()
            .exec();
        if (batch.length === 0) break;

        const deleted = await purgeReports(batch);
        purged += deleted;
        // Sem progresso (nada apagado) = não repetir o mesmo lote para sempre.
        if (deleted === 0 || batch.length < BATCH_SIZE) break;
    }

    if (purged > 0) console.log(`🧹 (reports) ${purged} relatório(s) da lixeira purgado(s) após a retenção.`);
    return purged;
};
