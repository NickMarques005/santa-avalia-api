import { Request, Response } from "express";
import { asyncHandler } from "@utils/handlers/async/asyncHandler";
import { handleSuccess } from "@utils/handlers/response/responseHandler";
import { GenerateReportDto } from "../dtos/generateReport.dto";
import { CreateReportShareDto } from "../dtos/reportShare.dto";
import { generateReportService } from "../services/generateReport.service";
import { getReportStatusService, getReportDownloadService, listReportsService, deleteReportService } from "../services/reportStatus.service";
import { createReportShareService, revokeReportShareService } from "../services/reportShare.service";
import { getAdminReportStats, REPORT_LIST_SORTS, ReportListSort } from "../repositories/report.repository";
import { REPORT_TYPES, ReportType } from "@app-types/models/report.model.types";

const parsePageLimit = (req: Request) => {
    const page = Math.max(1, Number(req.query.page ?? 1) || 1);
    const limit = req.query.limit ? Math.min(100, Math.max(1, Number(req.query.limit) || 20)) : 20;
    return { page, limit };
};

const isReportType = (value: unknown): value is ReportType =>
    typeof value === "string" && (REPORT_TYPES as readonly string[]).includes(value);

const isReportListSort = (value: unknown): value is ReportListSort =>
    typeof value === "string" && (REPORT_LIST_SORTS as readonly string[]).includes(value);

/** Mounted em /reports (flat) — RDN Relatórios §12. */
export const reportController = {
    generate: asyncHandler(async (req: Request, res: Response) => {
        const dto = GenerateReportDto.parse(req.body);
        const result = await generateReportService({ input: dto, requesterUid: req.user!.uid, origin: "adhoc" });
        return handleSuccess({ res, status: 201, message: "Geração de relatório solicitada", data: result, type: "report" });
    }),

    getStatus: asyncHandler(async (req: Request, res: Response) => {
        const result = await getReportStatusService(req.params.reportId, req.user!.uid);
        return handleSuccess({ res, data: result, type: "report" });
    }),

    download: asyncHandler(async (req: Request, res: Response) => {
        const result = await getReportDownloadService(req.params.reportId, req.user!.uid);
        return handleSuccess({ res, data: result, type: "report" });
    }),

    list: asyncHandler(async (req: Request, res: Response) => {
        const { page, limit } = parsePageLimit(req);
        const result = await listReportsService({
            requesterUid: req.user!.uid,
            eventId: typeof req.query.eventId === "string" ? req.query.eventId : undefined,
            type: isReportType(req.query.type) ? req.query.type : undefined,
            search: typeof req.query.search === "string" ? req.query.search.slice(0, 100) : undefined,
            sort: isReportListSort(req.query.sort) ? req.query.sort : undefined,
            page,
            limit,
        });
        const { items, ...meta } = result;
        return handleSuccess({ res, data: items, meta, type: "report" });
    }),

    remove: asyncHandler(async (req: Request, res: Response) => {
        await deleteReportService(req.params.reportId, req.user!.uid);
        return handleSuccess({ res, message: "Relatório removido", type: "report" });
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

    /** Mounted em /admin/reports/stats — checkRoleMiddleware(["administrador"]) já aplicado por admin.routes.ts. */
    adminStats: asyncHandler(async (_req: Request, res: Response) => {
        const result = await getAdminReportStats();
        return handleSuccess({ res, data: result, type: "report-stats" });
    }),
};
