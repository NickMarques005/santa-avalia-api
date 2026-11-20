import { Job } from "bullmq";
import { userSafeMessage } from "@utils/errors";
import { ReportModel } from "@domains/reports/models/report.model";
import { aggregateReportData } from "@domains/reports/services/reportAggregation.service";
import { renderReportFile } from "@domains/reports/services/reportFileRenderer.service";
import { reportStorageService, buildReportStorageKey } from "@resources/storage/services/reportStorage.service";
import { getReportContext, reportContextOf } from "@domains/reports/contexts";
import { checkMainTaskProgressIfPending } from "@domains/events/services/eventMainTasks.service";
import { emitReportUpdate } from "@domains/reports/helpers/emitReportUpdate.helper";
import { announceReportReady } from "@domains/reports/services/reportReady.service";
import { AssetService } from "@domains/assets/services/asset.service";
import { GenerateReportJobData } from "./generateReport.job";

const EPHEMERAL_TTL_MS = 60 * 60 * 1000; // 1h (RDN §4/§6)

/**
 * Job `generate-report` (RDN spec técnica §5). Roda pros dois caminhos
 * (ad-hoc e scheduled) — a diferenciação de origem já aconteceu em
 * `generateReportService`, aqui só resta montar o arquivo.
 */
export const generateReportProcessor = async (job: Job<GenerateReportJobData>) => {
    const { reportId } = job.data;

    const report = await ReportModel.findById(reportId).exec();
    if (!report) return;

    // Idempotência: a recuperação de relatórios presos (`reconcileStuckReports`) pode reenfileirar um relatório e
    // sobrar um job duplicado; quem já terminou (ou foi dado como falho/expirado) não é gerado de novo.
    if ((["ready", "persisted", "expired", "failed"] as string[]).includes(report.status)) return;
    const persist = job.data.persist ?? report.persistRequested ?? false;

    report.status = "generating";
    report.generationAttempts = (report.generationAttempts ?? 0) + 1;
    await report.save();
    emitReportUpdate(report);

    try {
        const aggregation = await aggregateReportData(report);

        // Resolve appearance CAMPO A CAMPO: o escolhido na geração (já congelado no doc) > default da origem > nenhum
        // (RDN §7). Antes, qualquer override (ex.: só a cor) descartava o default do evento inteiro, inclusive a logo.
        const adapter = getReportContext(reportContextOf(report));
        const originId = report[adapter.originKey];
        const eventDefault = originId ? await adapter.defaultAppearance(String(originId)) : null;
        const chosen = report.appearance;
        const primaryColor = chosen?.primaryColor || eventDefault?.primaryColor || undefined;
        // Logo: "sem logo" (de quem gerou ou, na falta, do evento) vence; senão a própria > a do evento > a padrão.
        const showLogo = chosen?.showLogo ?? eventDefault?.showLogo ?? undefined;
        const logoSource = showLogo === false ? null : chosen?.logoImageId ? chosen : eventDefault?.logoImageId ? eventDefault : null;
        // A aparência congelada no relatório é mais um dono da logo: herdar a do evento conta uma referência nova
        // (a própria já foi contada quando o pedido entrou).
        if (logoSource === eventDefault && logoSource?.logoImageId) {
            await AssetService.incrementAssetReference(logoSource.logoImageId, "report-logo");
        }
        const logoImageId = logoSource?.logoImageId ?? undefined;
        const logoUrl = logoSource?.logoUrl ?? undefined;
        if (primaryColor || logoImageId || showLogo !== undefined || chosen?.tableTheme) {
            report.appearance = { primaryColor, logoImageId, logoUrl, showLogo, tableTheme: chosen?.tableTheme };
        }

        const fileBuffer = await renderReportFile(report, aggregation);

        const storageKey = buildReportStorageKey(String(report._id), report.type, report.format, {
            eventId: report.filters.eventId ? String(report.filters.eventId) : null,
            presentationId: report.filters.presentationId ? String(report.filters.presentationId) : null,
            projectId: report.filters.projectId ? String(report.filters.projectId) : null,
            evaluationId: report.filters.evaluationId ? String(report.filters.evaluationId) : null,
        });

        await reportStorageService.uploadReportFile(storageKey, fileBuffer, report.format);
        // Prévia da tela de detalhe — best-effort: sem ela o relatório continua válido (a tela cai no "baixe o arquivo").
        await reportStorageService.uploadReportPreview(storageKey, aggregation).catch(() => undefined);

        report.storageKey = storageKey;
        report.fileSizeKb = Math.ceil(fileBuffer.byteLength / 1024);
        if (persist) {
            report.status = "persisted";
            report.expiresAt = null;
        } else {
            // Storage temporário reusa o mesmo bucket R2 (sem um segundo sistema de storage) — o job
            // `cleanup-ephemeral-reports` deleta o objeto e marca `expired` quando o TTL vence.
            report.status = "ready";
            report.expiresAt = new Date(Date.now() + EPHEMERAL_TTL_MS);
        }
        await report.save();
        emitReportUpdate(report);
        // 1º relatório do evento ⇒ conquista "report" (best-effort: nunca lança, não pode marcar o relatório como falho).
        void checkMainTaskProgressIfPending(report.eventId ? String(report.eventId) : null, "report", null);
        // Activity do relatório guardado + aviso #20 do gerado sozinho (D7.10) — best-effort, nunca falha a geração.
        void announceReportReady({
            id: String(report._id),
            title: report.title,
            type: report.type,
            format: report.format,
            status: report.status,
            autoGenerated: report.autoGenerated === true,
            eventId: report.eventId,
            eventName: report.eventName,
            createdBy: report.createdBy,
        }).catch(() => undefined);
    } catch (err) {
        report.status = "failed";
        report.errorMessage = userSafeMessage(err, "Não foi possível gerar o relatório. Tente novamente.");
        await report.save();
        emitReportUpdate(report);
    }
};
