import { Request, Response } from "express";
import { asyncHandler } from "@utils/handlers/async/asyncHandler";
import { handleSuccess } from "@utils/handlers/response/responseHandler";
import { TemplateDisciplineService } from "../services/template-discipline.service";
import { BulkTemplateIdsDto, CreateTemplateDisciplineDto, UpdateTemplateDisciplineDto } from "../dtos/template-discipline.dto";
import { TemplateVisibilityDto } from "@domains/templates/shared/templateVisibility.dto";
import { parsePageLimit } from "@utils/helpers/parse/query/parsePagination.helper";

const isAdmin = (req: Request) => req.user?.role === "administrador";

export const templateDisciplineController = {
  createTemplate: asyncHandler(async (req: Request, res: Response) => {
    const uid = req.user!.uid;
    const dto = CreateTemplateDisciplineDto.parse(req.body);
    const created = await TemplateDisciplineService.createTemplateService({ ...dto, ownerId: uid });
    return handleSuccess({ res, status: 201, message: "Template criado", data: created, type: "template" });
  }),

  listTemplates: asyncHandler(async (req: Request, res: Response) => {
    const { page, limit } = parsePageLimit(req);
    const search = (req.query.search as string) || "";
    const templateType = (req.query.templateType as string) || undefined;
    const includeArchived = (req.query.includeArchived as string) === "true";
    const includeDeleted = (req.query.includeDeleted as string) === "true";
    const tags = req.query.tags ? (Array.isArray(req.query.tags) ? (req.query.tags as string[]) : (req.query.tags as string).split(",")) : undefined;
    const sort = (req.query.sort as string) || undefined;
    const ownershipRaw = req.query.ownership as string | undefined;
    const ownership = ownershipRaw === "mine" ? "mine" : "all";

    const result = await TemplateDisciplineService.listTemplatesService({
      search,
      templateType,
      tags,
      includeArchived,
      includeDeleted,
      requesterId: req.user?.uid ?? null,
      isAdmin: isAdmin(req),
      ownership,
      sort,
      page,
      limit,
    });

    return handleSuccess({
      res,
      message: "Templates listados",
      data: result.items,
      meta: { page: result.page, limit: result.limit, total: result.total, counts: result.counts },
      type: "template",
    });
  }),

  getTemplateById: asyncHandler(async (req: Request, res: Response) => {
    const { id } = req.params;
    const tpl = await TemplateDisciplineService.getTemplateByIdService(id, req.user?.uid ?? null, isAdmin(req));
    return handleSuccess({ res, data: tpl, type: "template", message: "Template encontrado" });
  }),

  updateTemplate: asyncHandler(async (req: Request, res: Response) => {
    const { id } = req.params;
    const dto = UpdateTemplateDisciplineDto.parse(req.body);
    const uid = req.user!.uid;
    const tpl = await TemplateDisciplineService.updateTemplateService(id, dto, uid, isAdmin(req));
    return handleSuccess({ res, data: tpl, message: "Template atualizado", type: "template" });
  }),

  setVisibility: asyncHandler(async (req: Request, res: Response) => {
    const { id } = req.params;
    const { visibility } = TemplateVisibilityDto.parse(req.body);
    const uid = req.user!.uid;
    const tpl = await TemplateDisciplineService.setVisibilityService(id, visibility, uid, isAdmin(req));
    return handleSuccess({ res, data: tpl, message: "Visibilidade do template atualizada", type: "template" });
  }),

  duplicateTemplate: asyncHandler(async (req: Request, res: Response) => {
    const { id } = req.params;
    const uid = req.user!.uid;
    const duplicated = await TemplateDisciplineService.duplicateTemplateService(id, uid, isAdmin(req));
    return handleSuccess({ res, status: 201, message: "Template duplicado", data: duplicated, type: "template" });
  }),

  incrementUsage: asyncHandler(async (req: Request, res: Response) => {
    const { id } = req.params;
    const tpl = await TemplateDisciplineService.incrementUsageService(id);
    return handleSuccess({ res, data: tpl, message: "Uso do template incrementado", type: "template" });
  }),

  archiveTemplate: asyncHandler(async (req: Request, res: Response) => {
    const { id } = req.params;
    const uid = req.user!.uid;
    const tpl = await TemplateDisciplineService.archiveTemplateService(id, uid, isAdmin(req));
    return handleSuccess({ res, data: tpl, message: "Template arquivado", type: "template" });
  }),

  unarchiveTemplate: asyncHandler(async (req: Request, res: Response) => {
    const { id } = req.params;
    const uid = req.user!.uid;
    const tpl = await TemplateDisciplineService.unarchiveTemplateService(id, uid, isAdmin(req));
    return handleSuccess({ res, data: tpl, message: "Template desarquivado", type: "template" });
  }),

  deleteTemplate: asyncHandler(async (req: Request, res: Response) => {
    const { id } = req.params;
    const hard = req.query.hard === "true";
    const uid = req.user!.uid;
    await TemplateDisciplineService.deleteTemplateService(id, uid, isAdmin(req), hard);
    return handleSuccess({ res, message: "Template removido" });
  }),

  bulkArchiveTemplates: asyncHandler(async (req: Request, res: Response) => {
    const uid = req.user!.uid;
    const { ids } = BulkTemplateIdsDto.parse(req.body);
    const result = await TemplateDisciplineService.bulkArchiveTemplatesService(ids, uid, isAdmin(req));
    return handleSuccess({
      res,
      message: `${result.archived?.length ?? 0} template(s) arquivado(s)${result.failed.length ? `, ${result.failed.length} falharam` : ""}`,
      data: result,
      type: "template",
    });
  }),

  bulkDeleteTemplates: asyncHandler(async (req: Request, res: Response) => {
    const uid = req.user!.uid;
    const hard = req.query.hard === "true";
    const { ids } = BulkTemplateIdsDto.parse(req.body);
    const result = await TemplateDisciplineService.bulkDeleteTemplatesService(ids, uid, isAdmin(req), hard);
    return handleSuccess({
      res,
      message: `${result.deleted?.length ?? 0} template(s) removido(s)${result.failed.length ? `, ${result.failed.length} falharam` : ""}`,
      data: result,
      type: "template",
    });
  }),
};
