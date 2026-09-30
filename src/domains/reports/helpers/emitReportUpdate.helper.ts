import { getSocketIO } from "@resources/socket";
import { emitToRoom } from "@resources/socket/utils/emit";
import { reportRoom } from "@resources/socket/handlers/report.handler";

interface ReportUpdateSource {
    _id: unknown;
    status: string;
    errorMessage?: string | null;
    updatedAt?: Date;
}

/**
 * Avisa a room do relatório (`report:update`) de uma mudança de status. Compartilhado entre o worker de geração e a
 * recuperação de relatórios presos. Best-effort: o status já foi persistido — falha de socket nunca falha quem chama.
 */
export const emitReportUpdate = (report: ReportUpdateSource) => {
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
