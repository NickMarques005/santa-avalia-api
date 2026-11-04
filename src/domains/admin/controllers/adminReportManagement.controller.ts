import { Request, Response } from "express";
import { asyncHandler } from "@utils/handlers/async/asyncHandler";
import { handleSuccess } from "@utils/handlers/response/responseHandler";
import { adminReportManagementService } from "../services/adminReportManagement.service";
import { BulkReportIdsSchema, ListAdminReportsQuerySchema } from "../dtos/request/adminReport.dto";

export const adminReportManagementController = {
  listReports: asyncHandler(async (req: Request, res: Response) => {
    const query = ListAdminReportsQuerySchema.parse(req.query);
    const result = await adminReportManagementService.listReports(query);

    return handleSuccess({
      res,
      message: "Relatórios listados com sucesso.",
      data: result.reports,
      meta: result.meta,
      type: "reports",
    });
  }),

  getStats: asyncHandler(async (_req: Request, res: Response) => {
    const result = await adminReportManagementService.getStats();
    return handleSuccess({ res, data: result, type: "report-stats" });
  }),

  getFilterOptions: asyncHandler(async (_req: Request, res: Response) => {
    const result = await adminReportManagementService.getFilterOptions();
    return handleSuccess({ res, data: result, type: "report-filter-options" });
  }),

  trashReport: asyncHandler(async (req: Request, res: Response) => {
    await adminReportManagementService.trashReport(req.params.id, req.user!.uid);
    return handleSuccess({ res, message: "Relatório movido para a lixeira.", data: null, type: "report" });
  }),

  trashManyReports: asyncHandler(async (req: Request, res: Response) => {
    const { ids } = BulkReportIdsSchema.parse(req.body);
    const result = await adminReportManagementService.trashManyReports(ids, req.user!.uid);
    return handleSuccess({
      res,
      message: `${result.movedCount} relatório(s) movido(s) para a lixeira.`,
      data: result,
    });
  }),

  revokeSharesMany: asyncHandler(async (req: Request, res: Response) => {
    const { ids } = BulkReportIdsSchema.parse(req.body);
    const result = await adminReportManagementService.revokeSharesMany(ids, req.user!.uid);
    return handleSuccess({
      res,
      message: `${result.revokedCount} link(s) de compartilhamento revogado(s).`,
      data: result,
    });
  }),

  retryReport: asyncHandler(async (req: Request, res: Response) => {
    const report = await adminReportManagementService.retryReport(req.params.id);
    return handleSuccess({ res, message: "Geração do relatório reiniciada.", data: report, type: "report" });
  }),
};
