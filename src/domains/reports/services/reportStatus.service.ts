import * as reportRepo from "../repositories/report.repository";
import { reportStorageService } from "@resources/storage/services/reportStorage.service";
import { UserModel } from "@domains/users/models/user.model";
import { getReportContext, reportContextOf } from "../contexts";
import { resolveUserObjectId } from "@utils/helpers/user/resolveUserObjectId.helper";
import { ForbiddenError, NotFoundError, BadRequestError } from "@utils/errors";
import formatEntityId from "@utils/helpers/format/formatEntityId.helpers";
import { ReportDownloadResponse, ReportItem } from "@app-types/features/report/report.types";
import { ReportContext, ReportDocument, ReportFormatType, ReportType } from "@app-types/models/report.model.types";
import { buildReportDownloadName } from "../helpers/reportFormat.helper";
import { REPORT_TRASHABLE_STATUSES } from "../constants/reportTrash.constants";
import type { ReportContent } from "../documents/reportDocument.types";
import type { ReportListOrigin, ReportListSort } from "../repositories/report.repository";

/** `storageKey` é a chave interna do objeto no R2 — nunca sai na resposta (a rota de download já resolve signed URL server-side). */
export const fmt = (doc: unknown): ReportItem => {
    const formatted = formatEntityId(doc, { removeV: true, dateToIso: true, deep: true }) as any;
    if (!formatted) return formatted;
    const { storageKey, ...safe } = formatted;
    return safe as ReportItem;
};

/** Dono do relatório, admin, ou a gestão da origem (evento: canGenerateReports; apresentação: canManage) — mesma régua de quem pode gerar. */
export const assertCanAccessReport = async (report: Pick<ReportDocument, "createdBy" | "context" | "eventId" | "presentationId">, requesterUid: string) => {
    const requester = await UserModel.findOne({ uid: requesterUid }).select("role").lean().exec();
    if ((requester as any)?.role === "administrador") return;

    const requesterObjectId = await resolveUserObjectId(requesterUid);
    if (report.createdBy && requesterObjectId && String(report.createdBy) === String(requesterObjectId)) return;

    const adapter = getReportContext(reportContextOf(report));
    const originId = report[adapter.originKey];
    if (originId && (await adapter.canManageReports(String(originId), requesterUid))) return;

    throw new ForbiddenError("Sem permissão para acessar este relatório.", "INSUFFICIENT_EVENT_PERMISSION");
};

export const getReportStatusService = async (reportId: string, requesterUid: string): Promise<ReportItem> => {
    const report = await reportRepo.findActiveReportById(reportId).lean().exec();
    if (!report) throw new NotFoundError("Relatório não encontrado.");
    await assertCanAccessReport(report, requesterUid);

    const creator = report.createdBy ? await UserModel.findById(report.createdBy).select("name").lean().exec() : null;
    return { ...fmt(report), createdByName: creator?.name ?? null };
};

/** Conteúdo guardado na geração (`null` em relatórios anteriores à prévia ou sem arquivo ainda) — alimenta a prévia da tela de detalhe. */
export const getReportPreviewService = async (reportId: string, requesterUid: string): Promise<ReportContent | null> => {
    const report = await reportRepo.findActiveReportById(reportId).lean().exec();
    if (!report) throw new NotFoundError("Relatório não encontrado.");
    await assertCanAccessReport(report, requesterUid);

    if ((report.status !== "ready" && report.status !== "persisted") || !report.storageKey) return null;
    return reportStorageService.getReportPreview<ReportContent>(report.storageKey);
};

export const getReportDownloadService = async (reportId: string, requesterUid: string): Promise<ReportDownloadResponse> => {
    const report = await reportRepo.findActiveReportById(reportId).exec();
    if (!report) throw new NotFoundError("Relatório não encontrado.");
    await assertCanAccessReport(report, requesterUid);

    if (report.status !== "ready" && report.status !== "persisted") {
        throw new BadRequestError(`Relatório ainda não está pronto para download (status atual: ${report.status}).`);
    }
    if (!report.storageKey) throw new BadRequestError("Relatório sem arquivo associado.");

    // Nunca cacheia além do TTL — nova signed URL a cada chamada (RDN §12).
    const ttlSeconds = 15 * 60;
    const downloadUrl = await reportStorageService.getSignedDownloadUrl(report.storageKey, ttlSeconds, buildReportDownloadName(report.title, report.format));
    await reportRepo.markReportDownloaded(reportId);

    return { downloadUrl, expiresAt: new Date(Date.now() + ttlSeconds * 1000).toISOString() };
};

/** Escopo por origem: um evento OU uma apresentação. */
export interface ReportOriginScope {
    eventId?: string;
    presentationId?: string;
}

export interface ListReportsParams extends ReportOriginScope {
    requesterUid: string;
    type?: ReportType;
    format?: ReportFormatType;
    origin?: ReportListOrigin;
    search?: string;
    sort?: ReportListSort;
    page: number;
    limit: number;
}

/** Escopo de leitura da biblioteca: 1 origem (com permissão) ou, sem origem, os relatórios do próprio dono (admin vê todos). */
const resolveReportListScope = async (requesterUid: string, { eventId, presentationId }: ReportOriginScope) => {
    if (eventId && presentationId) throw new BadRequestError("Filtre por evento OU por apresentação.");
    const requester = await UserModel.findOne({ uid: requesterUid }).select("role").lean().exec();
    const isAdmin = (requester as any)?.role === "administrador";
    const scoped: { context: ReportContext; originId: string } | null = eventId
        ? { context: "event", originId: eventId }
        : presentationId
          ? { context: "presentation", originId: presentationId }
          : null;

    if (scoped && !isAdmin && !(await getReportContext(scoped.context).canManageReports(scoped.originId, requesterUid))) {
        throw new ForbiddenError("Sem permissão para listar os relatórios desta origem.", "INSUFFICIENT_EVENT_PERMISSION");
    }

    const requesterObjectId = await resolveUserObjectId(requesterUid);
    return {
        eventId,
        presentationId,
        createdBy: isAdmin || scoped ? undefined : requesterObjectId ? String(requesterObjectId) : undefined,
    };
};

/** `GET /reports/counts` — totais por tipo/formato/origem do mesmo escopo da listagem (barra de números da tela de relatórios). */
export const getReportCountsService = async (params: ReportOriginScope & { requesterUid: string }) => {
    const scope = await resolveReportListScope(params.requesterUid, params);
    return reportRepo.countReportsByFacets(scope);
};

/** Biblioteca de relatórios persistidos — cross-evento pro dono, ou escopado a 1 evento com permissão (RDN §12). */
export const listReportsService = async (params: ListReportsParams) => {
    const scope = await resolveReportListScope(params.requesterUid, params);
    const result = await reportRepo.findReportsPaged({
        ...scope,
        type: params.type,
        format: params.format,
        origin: params.origin,
        search: params.search,
        sort: params.sort,
        persistedOnly: true,
        page: params.page,
        limit: params.limit,
    });
    return { ...result, items: result.items.map(fmt) };
};

/** Manda o relatório (do dono ou qualquer, se admin) para a lixeira — recuperável pelo admin até a purga. */
export const deleteReportService = async (reportId: string, requesterUid: string) => {
    const report = await reportRepo.findActiveReportById(reportId).exec();
    if (!report) throw new NotFoundError("Relatório não encontrado.");

    const requester = await UserModel.findOne({ uid: requesterUid }).select("role").lean().exec();
    const requesterObjectId = await resolveUserObjectId(requesterUid);
    const isOwner = report.createdBy && requesterObjectId && String(report.createdBy) === String(requesterObjectId);
    const isAdmin = (requester as any)?.role === "administrador";

    if (!isOwner && !isAdmin) {
        throw new ForbiddenError("Só o dono do relatório ou um administrador pode removê-lo.");
    }
    if (!(REPORT_TRASHABLE_STATUSES as readonly string[]).includes(report.status)) {
        throw new BadRequestError("Aguarde a geração terminar para remover este relatório.");
    }

    await reportRepo.trashReportById(reportId, requesterObjectId ? String(requesterObjectId) : null);
};

/** Relatórios persistidos de 1 evento para a Visão Geral de recursos — a permissão (`canGenerateReports`) é checada por quem chama. */
export const listEventReportsForOverviewService = async (params: { eventId: string; search?: string; sort: ReportListSort; page: number; limit: number }) => {
    const result = await reportRepo.findReportsPaged({ ...params, persistedOnly: true });
    return { items: result.items.map(fmt), total: result.total };
};
