import { ReportModel } from "../models/report.model";
import { emitReportUpdate } from "../helpers/emitReportUpdate.helper";
import { enqueueGenerateReportJob } from "@resources/queues/workers/reports/generateReport/generateReport.job";

/**
 * Recuperação de relatórios presos (plano "Redis descartável"): o documento `Report` no Mongo é a fonte da verdade
 * (`requested → generating → ready|persisted|failed`) e o job do BullMQ só EXECUTA. Se o Redis perder o job (zerou,
 * reiniciou sem persistência) ou o worker morrer no meio, o relatório ficaria para sempre em `requested`/`generating`.
 * O loop de manutenção chama `reconcileStuckReports` e reenfileira — a geração é idempotente (a chave no storage é
 * determinística por relatório e o processador ignora relatório já finalizado), então reprocessar é seguro.
 */

/** `requested` sem worker pegar há mais que isso = job perdido. */
export const REQUESTED_STUCK_AFTER_MS = 2 * 60 * 1000;
/** `generating` sem progresso há mais que isso = worker morreu no meio da geração. */
export const GENERATING_STUCK_AFTER_MS = 15 * 60 * 1000;
/** Depois de tantas tentativas de geração o relatório vai para `failed` em vez de ficar tentando para sempre. */
export const MAX_GENERATION_ATTEMPTS = 3;
const SWEEP_LIMIT = 50;

export interface StuckReportsReport {
    requeued: number;
    failed: number;
}

const markFailed = async (reportId: unknown, errorMessage: string, fromStatus: "requested" | "generating") => {
    const failed = await ReportModel.findOneAndUpdate(
        { _id: reportId, status: fromStatus },
        { $set: { status: "failed", errorMessage } },
        { new: true },
    ).exec();
    if (failed) emitReportUpdate(failed);
    return !!failed;
};

export const reconcileStuckReports = async (now: Date = new Date()): Promise<StuckReportsReport> => {
    const report: StuckReportsReport = { requeued: 0, failed: 0 };

    // 1) `requested` parado: o job nunca foi pego (Redis perdeu / enqueue falhou no agendamento).
    const requested = await ReportModel.find({
        status: "requested",
        updatedAt: { $lt: new Date(now.getTime() - REQUESTED_STUCK_AFTER_MS) },
    })
        .select("_id persistRequested generationAttempts")
        .limit(SWEEP_LIMIT)
        .lean()
        .exec();

    for (const stuck of requested) {
        try {
            if ((stuck.generationAttempts ?? 0) >= MAX_GENERATION_ATTEMPTS) {
                if (await markFailed(stuck._id, "A geração do relatório não pôde ser concluída. Tente gerar novamente.", "requested")) report.failed++;
                continue;
            }
            await enqueueGenerateReportJob(String(stuck._id), stuck.persistRequested ?? false);
            // Reenfileirado: bump em `updatedAt` (timestamps do Mongoose) para a próxima passada não repetir já.
            await ReportModel.updateOne({ _id: stuck._id, status: "requested" }, { $set: { errorMessage: null } }).exec();
            report.requeued++;
        } catch (err) {
            console.error(`❌ (reportRecovery) Falha ao reenfileirar o relatório ${String(stuck._id)}:`, err);
        }
    }

    // 2) `generating` parado: o worker morreu no meio. Reabre como `requested` (claim atômico) e reenfileira,
    //    ou desiste depois de MAX_GENERATION_ATTEMPTS tentativas.
    const generating = await ReportModel.find({
        status: "generating",
        updatedAt: { $lt: new Date(now.getTime() - GENERATING_STUCK_AFTER_MS) },
    })
        .select("_id persistRequested generationAttempts")
        .limit(SWEEP_LIMIT)
        .lean()
        .exec();

    for (const stuck of generating) {
        try {
            if ((stuck.generationAttempts ?? 0) >= MAX_GENERATION_ATTEMPTS) {
                if (await markFailed(stuck._id, "Tempo esgotado na geração do relatório. Tente gerar novamente.", "generating")) report.failed++;
                continue;
            }
            const reopened = await ReportModel.findOneAndUpdate(
                { _id: stuck._id, status: "generating", updatedAt: { $lt: new Date(now.getTime() - GENERATING_STUCK_AFTER_MS) } },
                { $set: { status: "requested", errorMessage: null } },
                { new: true },
            ).exec();
            if (!reopened) continue; // outra instância já reabriu
            emitReportUpdate(reopened);
            await enqueueGenerateReportJob(String(stuck._id), stuck.persistRequested ?? false);
            report.requeued++;
        } catch (err) {
            console.error(`❌ (reportRecovery) Falha ao recuperar o relatório ${String(stuck._id)}:`, err);
        }
    }

    return report;
};

/** Passada do loop de manutenção: só loga quando agiu. */
export const runStuckReportSweep = async (): Promise<StuckReportsReport> => {
    const report = await reconcileStuckReports();
    if (report.requeued + report.failed > 0) console.log("📄 (reportRecovery) Relatórios presos tratados:", report);
    return report;
};
