import { Request, Response } from "express";
import { asyncHandler } from "@utils/handlers/async/asyncHandler";
import { handleSuccess } from "@utils/handlers/response/responseHandler";
import { ReportTemplateService } from "../services/report-template.service";
import {
  BulkTemplateIdsDto,
  CreateReportTemplateDto,
  ListReportTemplatesQueryDto,
  UpdateReportTemplateDto,
} from "../dtos/report-template.dto";
import { TemplateVisibilityDto } from "@domains/templates/shared/templateVisibility.dto";
import { parsePageLimit } from "@utils/helpers/parse/query/parsePagination.helper";

const isAdmin = (req: Request) => req.user?.role === "administrador";

// Erros (Zod, HttpError, CastError…) sobem pro errorManagementMiddleware via asyncHandler — sem try/catch local.
export const reportTemplateController = {
  createTemplate: asyncHandler(async (req: Request, res: Response) => {
    const dto = CreateReportTemplateDto.parse(req.body);
    const created = await ReportTemplateService.createReportTemplateService({ ...dto, ownerId: req.user!.uid });
    return handleSuccess({ res, status: 201, message: "Template criado", data: created, type: "report-template" });
  }),

  listTemplates: asyncHandler(async (req: Request, res: Response) => {
    const { page, limit } = parsePageLimit(req);
    const { context, reportType, format, sort } = ListReportTemplatesQueryDto.parse({
      context: req.query.context || undefined,
      reportType: req.query.reportType || undefined,
      format: req.query.format || undefined,
      sort: req.query.sort || undefined,
    });
    const tags = req.query.tags
      ? Array.isArray(req.query.tags)
        ? (req.query.tags as string[])
        : (req.query.tags as string).split(",")
      : undefined;

    const result = await ReportTemplateService.listReportTemplatesService({
      search: (req.query.search as string) || "",
      tags,
      context,
      reportType,
      format,
      requesterId: req.user!.uid,
      isAdmin: isAdmin(req),
      includeArchived: (req.query.includeArchived as string) === "true",
      ownership: req.query.ownership === "mine" ? "mine" : "all",
      sort,
      page,
      limit,
    });
    return handleSuccess({
      res,
      message: "Templates listados",
      data: result.items,
      meta: {
        page: result.page,
        limit: result.limit,
        total: result.total,
        totalPages: result.totalPages,
        counts: result.counts,
      },
      type: "report-template",
    });
  }),

  getTemplateById: asyncHandler(async (req: Request, res: Response) => {
    const template = await ReportTemplateService.getVisibleReportTemplateService(req.params.id, req.user!.uid, isAdmin(req));
    return handleSuccess({ res, message: "Template encontrado", data: template, type: "report-template" });
  }),

  updateTemplate: asyncHandler(async (req: Request, res: Response) => {
    const dto = UpdateReportTemplateDto.parse(req.body);
    const updated = await ReportTemplateService.updateReportTemplateService(req.params.id, dto, req.user!.uid, isAdmin(req));
    return handleSuccess({ res, message: "Template atualizado", data: updated, type: "report-template" });
  }),

  setVisibility: asyncHandler(async (req: Request, res: Response) => {
    const { visibility } = TemplateVisibilityDto.parse(req.body);
    const updated = await ReportTemplateService.setVisibilityService(req.params.id, visibility, req.user!.uid, isAdmin(req));
    return handleSuccess({ res, message: "Visibilidade do template atualizada", data: updated, type: "report-template" });
  }),

  archiveTemplate: asyncHandler(async (req: Request, res: Response) => {
    const updated = await ReportTemplateService.archiveReportTemplateService(req.params.id, req.user!.uid, isAdmin(req));
    return handleSuccess({ res, message: "Template arquivado", data: updated, type: "report-template" });
  }),

  unarchiveTemplate: asyncHandler(async (req: Request, res: Response) => {
    const updated = await ReportTemplateService.unarchiveReportTemplateService(req.params.id, req.user!.uid, isAdmin(req));
    return handleSuccess({ res, message: "Template desarquivado", data: updated, type: "report-template" });
  }),

  incrementUsage: asyncHandler(async (req: Request, res: Response) => {
    const updated = await ReportTemplateService.incrementReportTemplateUsageService(req.params.id);
    return handleSuccess({ res, message: "Uso do template incrementado", data: updated, type: "report-template" });
  }),

  deleteTemplate: asyncHandler(async (req: Request, res: Response) => {
    await ReportTemplateService.deleteReportTemplateService(req.params.id, req.user!.uid, isAdmin(req), req.query.hard === "true");
    return handleSuccess({ res, message: "Template removido" });
  }),

  duplicateTemplate: asyncHandler(async (req: Request, res: Response) => {
    const duplicated = await ReportTemplateService.duplicateReportTemplateService(req.params.id, req.user!.uid, isAdmin(req));
    return handleSuccess({ res, status: 201, message: "Template duplicado", data: duplicated, type: "report-template" });
  }),

  bulkArchiveTemplates: asyncHandler(async (req: Request, res: Response) => {
    const { ids } = BulkTemplateIdsDto.parse(req.body);
    const result = await ReportTemplateService.bulkArchiveReportTemplatesService(ids, req.user!.uid, isAdmin(req));
    return handleSuccess({
      res,
      message: `${result.archived?.length ?? 0} template(s) arquivado(s)${result.failed.length ? `, ${result.failed.length} falharam` : ""}`,
      data: result,
      type: "report-template",
    });
  }),

  bulkDeleteTemplates: asyncHandler(async (req: Request, res: Response) => {
    const { ids } = BulkTemplateIdsDto.parse(req.body);
    const result = await ReportTemplateService.bulkDeleteReportTemplatesService(
      ids,
      req.user!.uid,
      isAdmin(req),
      req.query.hard === "true",
    );
    return handleSuccess({
      res,
      message: `${result.deleted?.length ?? 0} template(s) removido(s)${result.failed.length ? `, ${result.failed.length} falharam` : ""}`,
      data: result,
      type: "report-template",
    });
  }),
};
