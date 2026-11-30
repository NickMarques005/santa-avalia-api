import { reportStorageService } from "@resources/storage/services/reportStorage.service";
import { releaseReportLogo } from "../helpers/reportLogoAssets.helper";
import { deleteReportShareLinksForPurgeReports, deleteReportsForPurgeReports } from "../repositories/reportPurge.repository";

export interface PurgeableReport {
    _id: unknown;
    storageKey?: string | null;
    appearance?: Parameters<typeof releaseReportLogo>[0];
}

/**
 * Apagamento DEFINITIVO de relatórios (esvaziar lixeira, excluir da lixeira, job de retenção): arquivo no R2
 * (+ prévia), links de compartilhamento, documento e referência do logo — nessa ordem, para nunca sobrar arquivo
 * órfão apontado por documento já removido. Falha de R2/logo de um item não derruba o lote (best-effort).
 */
export const purgeReports = async (reports: PurgeableReport[]): Promise<number> => {
    if (reports.length === 0) return 0;
    const ids = reports.map((r) => r._id);

    await Promise.allSettled(reports.filter((r) => r.storageKey).map((r) => reportStorageService.deleteReportFile(r.storageKey as string)));
    await deleteReportShareLinksForPurgeReports(ids);
    const { deletedCount } = await deleteReportsForPurgeReports(ids);
    await Promise.allSettled(reports.map((r) => releaseReportLogo(r.appearance)));

    return deletedCount ?? 0;
};
