import { Request, Response } from "express";
import { asyncHandler } from "@utils/handlers/async/asyncHandler";
import { handleSuccess } from "@utils/handlers/response/responseHandler";
import { GenerateReportDto } from "../dtos/generateReport.dto";
import { CreateReportShareDto } from "../dtos/reportShare.dto";
import { generateReportService } from "../services/generateReport.service";
import { ReportTemplateService } from "@domains/templates/report/services/report-template.service";
import { getReportStatusService, getReportPreviewService, getReportDownloadService, listReportsService, getReportCountsService, deleteReportService } from "../services/reportStatus.service";
import { createReportShareService, listReportSharesService, revokeReportShareService } from "../services/reportShare.service";
import { REPORT_LIST_ORIGINS, REPORT_LIST_SORTS, ReportListOrigin, ReportListSort } from "../repositories/report.repository";
import { REPORT_CATALOG } from "../constants/reportCatalog.constants";
import { REPORT_FORMATS, REPORT_TYPES, ReportFormatType, ReportType } from "@app-types/models/report.model.types";

const parsePageLimit = (req: Request) => {
    const page = Math.max(1, Number(req.query.page ?? 1) || 1);
    const limit = req.query.limit ? Math.min(100, Math.max(1, Number(req.query.limit) || 20)) : 20;
    return { page, limit };
};

const isReportType = (value: unknown): value is ReportType =>
    typeof value === "string" && (REPORT_TYPES as readonly string[]).includes(value);

const isReportFormat = (value: unknown): value is ReportFormatType =>
    typeof value === "string" && (REPORT_FORMATS as readonly string[]).includes(value);

const isReportListOrigin = (value: unknown): value is ReportListOrigin =>
    typeof value === "string" && (REPORT_LIST_ORIGINS as readonly string[]).includes(value);

const isReportListSort = (value: unknown): value is ReportListSort =>
    typeof value === "string" && (REPORT_LIST_SORTS as readonly string[]).includes(value);

/** Mounted em /reports (flat) — RDN Relatórios §12. */
export const reportController = {
    generate: asyncHandler(async (req: Request, res: Response) => {
        const dto = GenerateReportDto.parse(req.body);
        const result = await generateReportService({ input: dto, requesterUid: req.user!.uid, origin: "adhoc" });
        // Só depois do pedido aceito: um template aplicado a uma geração recusada não conta como uso.
        if (dto.templateId) {
            await ReportTemplateService.registerReportTemplateUsageService(dto.templateId, req.user!.uid, req.user?.role === "administrador");
        }
        return handleSuccess({ res, status: 201, message: "Geração de relatório solicitada", data: result, type: "report" });
    }),

    getStatus: asyncHandler(async (req: Request, res: Response) => {
        const result = await getReportStatusService(req.params.reportId, req.user!.uid);
        return handleSuccess({ res, data: result, type: "report" });
    }),

    getPreview: asyncHandler(async (req: Request, res: Response) => {
        const content = await getReportPreviewService(req.params.reportId, req.user!.uid);
        return handleSuccess({ res, data: { content }, type: "report" });
    }),

    listShares: asyncHandler(async (req: Request, res: Response) => {
        const result = await listReportSharesService(req.params.reportId, req.user!.uid);
        return handleSuccess({ res, data: result, type: "report-share" });
    }),

    download: asyncHandler(async (req: Request, res: Response) => {
        const result = await getReportDownloadService(req.params.reportId, req.user!.uid);
        return handleSuccess({ res, data: result, type: "report" });
    }),

    /** Catálogo fixo (tipos e peças por contexto) — a tela de geração lê daqui, sem cópia no front. */
    catalog: asyncHandler(async (_req: Request, res: Response) => handleSuccess({ res, data: REPORT_CATALOG, type: "report" })),

    list: asyncHandler(async (req: Request, res: Response) => {
        const { page, limit } = parsePageLimit(req);
        const result = await listReportsService({
            requesterUid: req.user!.uid,
            eventId: typeof req.query.eventId === "string" ? req.query.eventId : undefined,
            presentationId: typeof req.query.presentationId === "string" ? req.query.presentationId : undefined,
            type: isReportType(req.query.type) ? req.query.type : undefined,
            format: isReportFormat(req.query.format) ? req.query.format : undefined,
            origin: isReportListOrigin(req.query.origin) ? req.query.origin : undefined,
            search: typeof req.query.search === "string" ? req.query.search.slice(0, 100) : undefined,
            sort: isReportListSort(req.query.sort) ? req.query.sort : undefined,
            page,
            limit,
        });
        const { items, ...meta } = result;
        return handleSuccess({ res, data: items, meta, type: "report" });
    }),

    counts: asyncHandler(async (req: Request, res: Response) => {
        const result = await getReportCountsService({
            requesterUid: req.user!.uid,
            eventId: typeof req.query.eventId === "string" ? req.query.eventId : undefined,
            presentationId: typeof req.query.presentationId === "string" ? req.query.presentationId : undefined,
        });
        return handleSuccess({ res, data: result, type: "report" });
    }),

    remove: asyncHandler(async (req: Request, res: Response) => {
        await deleteReportService(req.params.reportId, req.user!.uid);
        return handleSuccess({ res, message: "Relatório movido para a lixeira", type: "report" });
    }),

    createShare: asyncHandler(async (req: Request, res: Response) => {
        const dto = CreateReportShareDto.parse(req.body ?? {});
        const result = await createReportShareService(req.params.reportId, dto, req.user!.uid);
        return handleSuccess({ res, status: 201, message: "Link de compartilhamento criado", data: result, type: "report-share" });
    }),

    revokeShare: asyncHandler(async (req: Request, res: Response) => {
        await revokeReportShareService(req.params.shareId, req.user!.uid);
        return handleSuccess({ res, message: "Link de compartilhamento revogado", type: "report-share" });
    }),
};
