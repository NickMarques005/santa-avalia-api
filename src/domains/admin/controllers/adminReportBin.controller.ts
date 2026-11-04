import { Request, Response } from "express";
import { asyncHandler } from "@utils/handlers/async/asyncHandler";
import { handleSuccess } from "@utils/handlers/response/responseHandler";
import { adminReportBinService } from "../services/adminReportBin.service";
import { BulkReportIdsSchema, ListBinReportsQuerySchema } from "../dtos/request/adminReport.dto";

export const adminReportBinController = {
  listBinReports: asyncHandler(async (req: Request, res: Response) => {
    const query = ListBinReportsQuerySchema.parse(req.query);
    const result = await adminReportBinService.listBinReports(query);

    return handleSuccess({
      res,
      message: "Lixeira listada com sucesso.",
      data: result.reports,
      meta: result.meta,
      type: "reports",
    });
  }),

  getBinStats: asyncHandler(async (_req: Request, res: Response) => {
    const result = await adminReportBinService.getBinStats();
    return handleSuccess({ res, data: result, type: "report-bin-stats" });
  }),

  restoreReport: asyncHandler(async (req: Request, res: Response) => {
    const report = await adminReportBinService.restoreReport(req.params.id);
    return handleSuccess({ res, message: "Relatório restaurado com sucesso.", data: report, type: "report" });
  }),

  restoreManyReports: asyncHandler(async (req: Request, res: Response) => {
    const { ids } = BulkReportIdsSchema.parse(req.body);
    const result = await adminReportBinService.restoreManyReports(ids);
    return handleSuccess({
      res,
      message: `${result.restoredCount} relatório(s) restaurado(s) com sucesso.`,
      data: result,
    });
  }),

  restoreAllReports: asyncHandler(async (_req: Request, res: Response) => {
    const result = await adminReportBinService.restoreAllReports();
    return handleSuccess({
      res,
      message: `${result.restoredCount} relatório(s) restaurado(s) com sucesso.`,
      data: result,
    });
  }),

  permanentDeleteReport: asyncHandler(async (req: Request, res: Response) => {
    await adminReportBinService.permanentDeleteReport(req.params.id);
    return handleSuccess({ res, message: "Relatório excluído permanentemente.", data: null, type: "report" });
  }),

  permanentDeleteManyReports: asyncHandler(async (req: Request, res: Response) => {
    const { ids } = BulkReportIdsSchema.parse(req.body);
    const result = await adminReportBinService.permanentDeleteManyReports(ids);
    return handleSuccess({
      res,
      message: `${result.deletedCount} relatório(s) excluído(s) permanentemente.`,
      data: result,
    });
  }),

  emptyBin: asyncHandler(async (_req: Request, res: Response) => {
    const result = await adminReportBinService.emptyBin();
    return handleSuccess({
      res,
      message: `Lixeira esvaziada: ${result.deletedCount} relatório(s) excluído(s) permanentemente.`,
      data: result,
    });
  }),
};
