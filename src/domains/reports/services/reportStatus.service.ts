import * as reportRepo from "../repositories/report.repository";
import { reportStorageService } from "@resources/storage/services/reportStorage.service";
import { UserModel } from "@domains/users/models/user.model";
import { getEventWithMembers } from "@domains/events/helpers/loadEventWithMembers.helper";
import { checkEventPermission } from "@domains/events/helpers/checkEventPermission.helper";
import { resolveUserObjectId } from "@utils/helpers/user/resolveUserObjectId.helper";
import { ForbiddenError, NotFoundError, BadRequestError } from "@utils/errors";
import formatEntityId from "@utils/helpers/format/formatEntityId.helpers";
import { ReportDownloadResponse, ReportItem } from "@app-types/features/report/report.types";
import { ReportType } from "@app-types/models/report.model.types";
import type { ReportListSort } from "../repositories/report.repository";

/** `storageKey` é a chave interna do objeto no R2 — nunca sai na resposta (a rota de download já resolve signed URL server-side). */
const fmt = (doc: unknown): ReportItem => {
    const formatted = formatEntityId(doc, { removeV: true, dateToIso: true, deep: true }) as any;
    if (!formatted) return formatted;
    const { storageKey, ...safe } = formatted;
    return safe as ReportItem;
};

/** Dono do relatório, admin, ou quem tem canGenerateReports no evento — mesma régua de quem pode gerar. */
export const assertCanAccessReport = async (report: { createdBy?: unknown; eventId?: unknown }, requesterUid: string) => {
    const requester = await UserModel.findOne({ uid: requesterUid }).select("role").lean().exec();
    if ((requester as any)?.role === "administrador") return;

    const requesterObjectId = await resolveUserObjectId(requesterUid);
    if (report.createdBy && requesterObjectId && String(report.createdBy) === String(requesterObjectId)) return;

    if (report.eventId) {
        const event = await getEventWithMembers(String(report.eventId));
        if (event && checkEventPermission(event, requesterUid, "canGenerateReports")) return;
    }

    throw new ForbiddenError("Sem permissão para acessar este relatório.", "INSUFFICIENT_EVENT_PERMISSION");
};

export const getReportStatusService = async (reportId: string, requesterUid: string): Promise<ReportItem> => {
    const report = await reportRepo.findReportById(reportId).lean().exec();
    if (!report) throw new NotFoundError("Relatório não encontrado.");
    await assertCanAccessReport(report, requesterUid);
    return fmt(report);
};

export const getReportDownloadService = async (reportId: string, requesterUid: string): Promise<ReportDownloadResponse> => {
    const report = await reportRepo.findReportById(reportId).exec();
    if (!report) throw new NotFoundError("Relatório não encontrado.");
    await assertCanAccessReport(report, requesterUid);

    if (report.status !== "ready" && report.status !== "persisted") {
        throw new BadRequestError(`Relatório ainda não está pronto para download (status atual: ${report.status}).`);
    }
    if (!report.storageKey) throw new BadRequestError("Relatório sem arquivo associado.");

    // Nunca cacheia além do TTL — nova signed URL a cada chamada (RDN §12).
    const ttlSeconds = 15 * 60;
    const downloadUrl = await reportStorageService.getSignedDownloadUrl(report.storageKey, ttlSeconds);
    await reportRepo.markReportDownloaded(reportId);

    return { downloadUrl, expiresAt: new Date(Date.now() + ttlSeconds * 1000).toISOString() };
};

export interface ListReportsParams {
    requesterUid: string;
    eventId?: string;
    type?: ReportType;
    search?: string;
    sort?: ReportListSort;
    page: number;
    limit: number;
}

/** Biblioteca de relatórios persistidos — cross-evento pro dono, ou escopado a 1 evento com permissão (RDN §12). */
export const listReportsService = async (params: ListReportsParams) => {
    const requester = await UserModel.findOne({ uid: params.requesterUid }).select("role").lean().exec();
    const isAdmin = (requester as any)?.role === "administrador";

    if (params.eventId && !isAdmin) {
        const event = await getEventWithMembers(params.eventId);
        if (!event || !checkEventPermission(event, params.requesterUid, "canGenerateReports")) {
            throw new ForbiddenError("Sem permissão para listar relatórios deste evento.", "INSUFFICIENT_EVENT_PERMISSION");
        }
    }

    const requesterObjectId = await resolveUserObjectId(params.requesterUid);
    const result = await reportRepo.findReportsPaged({
        eventId: params.eventId,
        createdBy: isAdmin || params.eventId ? undefined : requesterObjectId ? String(requesterObjectId) : undefined,
        type: params.type,
        search: params.search,
        sort: params.sort,
        persistedOnly: true,
        page: params.page,
        limit: params.limit,
    });
    return { ...result, items: result.items.map(fmt) };
};

export const deleteReportService = async (reportId: string, requesterUid: string) => {
    const report = await reportRepo.findReportById(reportId).exec();
    if (!report) throw new NotFoundError("Relatório não encontrado.");

    const requester = await UserModel.findOne({ uid: requesterUid }).select("role").lean().exec();
    const requesterObjectId = await resolveUserObjectId(requesterUid);
    const isOwner = report.createdBy && requesterObjectId && String(report.createdBy) === String(requesterObjectId);
    const isAdmin = (requester as any)?.role === "administrador";

    if (!isOwner && !isAdmin) {
        throw new ForbiddenError("Só o dono do relatório ou um administrador pode removê-lo.");
    }

    if (report.storageKey) {
        await reportStorageService.deleteReportFile(report.storageKey);
    }
    await reportRepo.deleteReportById(reportId);
};
