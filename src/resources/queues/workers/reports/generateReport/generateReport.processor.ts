import { Job } from "bullmq";
import { ReportModel } from "@domains/reports/models/report.model";
import { aggregateReportData } from "@domains/reports/services/reportAggregation.service";
import { renderReportFile } from "@domains/reports/services/reportFileRenderer.service";
import { reportStorageService, buildReportStorageKey } from "@resources/storage/services/reportStorage.service";
import { getEventWithMembers } from "@domains/events/helpers/loadEventWithMembers.helper";
import { getSocketIO } from "@resources/socket";
import { emitToRoom } from "@resources/socket/utils/emit";
import { reportRoom } from "@resources/socket/handlers/report.handler";
import { GenerateReportJobData } from "./generateReport.job";
import { ReportDocument } from "@app-types/models/report.model.types";

const EPHEMERAL_TTL_MS = 60 * 60 * 1000; // 1h (RDN §4/§6)

const emitReportUpdate = (report: ReportDocument) => {
    try {
        emitToRoom(getSocketIO(), reportRoom(String(report._id)), "report:update", {
            reportId: String(report._id),
            status: report.status,
            errorMessage: report.errorMessage ?? null,
            updatedAt: (report.updatedAt ?? new Date()).toISOString(),
        });
    } catch {
        // Socket.IO pode não estar inicializado em contexto de worker isolado — não deve derrubar o job.
    }
};

/**
 * Job `generate-report` (RDN spec técnica §5). Roda pros dois caminhos
 * (ad-hoc e scheduled) — a diferenciação de origem já aconteceu em
 * `generateReportService`, aqui só resta montar o arquivo.
 */
export const generateReportProcessor = async (job: Job<GenerateReportJobData>) => {
    const { reportId, persist } = job.data;

    const report = await ReportModel.findById(reportId).exec();
    if (!report) return;

    report.status = "generating";
    await report.save();
    emitReportUpdate(report);

    try {
        const aggregation = await aggregateReportData(report);

        // Resolve appearance: override (já congelado no doc na criação) > default do evento > nenhum (RDN §7).
        if (!report.appearance) {
            const event = report.eventId ? await getEventWithMembers(String(report.eventId)) : null;
            const eventDefault = event?.settings?.reports?.appearance;
            if (eventDefault && (eventDefault.primaryColor || eventDefault.logoUrl)) {
                report.appearance = eventDefault;
            }
        }

        const fileBuffer = await renderReportFile(report, aggregation);

        const storageKey = buildReportStorageKey(String(report._id), report.type, report.format, {
            eventId: report.filters.eventId ? String(report.filters.eventId) : null,
            projectId: report.filters.projectId ? String(report.filters.projectId) : null,
            evaluationId: report.filters.evaluationId ? String(report.filters.evaluationId) : null,
        });

        await reportStorageService.uploadReportFile(storageKey, fileBuffer, report.format);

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
    } catch (err) {
        report.status = "failed";
        report.errorMessage = err instanceof Error ? err.message : "Falha desconhecida na geração do relatório.";
        await report.save();
        emitReportUpdate(report);
    }
};
