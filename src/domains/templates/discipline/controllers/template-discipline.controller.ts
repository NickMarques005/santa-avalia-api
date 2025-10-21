import { Request, Response } from "express";
import { asyncHandler } from "@utils/handlers/async/asyncHandler";
import { handleSuccess, handleError } from "@utils/handlers/response/responseHandler";
import { TemplateDisciplineService } from "../services/template-discipline.service";

export const templateDisciplineController = {
  createTemplate: asyncHandler(async (req: Request, res: Response) => {
    try {
      const body = req.body;
      const createdBy = req.user?.uid || null;

      const created = await TemplateDisciplineService.createTemplateService({ ...body, createdBy });
      return handleSuccess({ res, status: 201, message: "Template criado", data: created, type: "template" });
    } catch (err: any) {
      return handleError({ res, status: err.statusCode || 500, error: err.message || "Erro ao criar template" });
    }
  }),

  listTemplates: asyncHandler(async (req: Request, res: Response) => {
    try {
      const page = Math.max(1, parseInt((req.query.page as string) || "1", 10));
      const limit = Math.min(100, Math.max(1, parseInt((req.query.limit as string) || "20", 10)));
      const search = (req.query.search as string) || "";
      const templateType = (req.query.templateType as string) || undefined;
      const includeArchived = (req.query.includeArchived as string) === "true";
      const includeDeleted = (req.query.includeDeleted as string) === "true";
      const tags = req.query.tags ? (Array.isArray(req.query.tags) ? (req.query.tags as string[]) : (req.query.tags as string).split(",")) : undefined;

      const result = await TemplateDisciplineService.listTemplatesService({
        search,
        templateType,
        tags,
        includeArchived,
        includeDeleted,
        page,
        limit,
      });

      return handleSuccess({ res, message: "Templates listados", data: result.items, meta: { page: result.page, limit: result.limit, total: result.total }, type: "template" });
    } catch (err: any) {
      return handleError({ res, status: err.statusCode || 500, error: err.message || "Erro ao listar templates" });
    }
  }),

  getTemplateById: asyncHandler(async (req: Request, res: Response) => {
    try {
      const { id } = req.params;
      const tpl = await TemplateDisciplineService.getTemplateByIdService(id);
      return handleSuccess({ res, data: tpl, type: "template", message: "Template encontrado" });
    } catch (err: any) {
      return handleError({ res, status: err.statusCode || 500, error: err.message || "Erro ao buscar template" });
    }
  }),

  updateTemplate: asyncHandler(async (req: Request, res: Response) => {
    try {
      const { id } = req.params;
      const updates = req.body;
      const updatedBy = req.user?.uid;
      const tpl = await TemplateDisciplineService.updateTemplateService(id, updates, updatedBy);
      return handleSuccess({ res, data: tpl, message: "Template atualizado", type: "template" });
    } catch (err: any) {
      return handleError({ res, status: err.statusCode || 500, error: err.message || "Erro ao atualizar template" });
    }
  }),

  incrementUsage: asyncHandler(async (req: Request, res: Response) => {
    try {
      const { id } = req.params;
      const tpl = await TemplateDisciplineService.incrementUsageService(id);
      return handleSuccess({ res, data: tpl, message: "Uso do template incrementado", type: "template" });
    } catch (err: any) {
      return handleError({ res, status: err.statusCode || 500, error: err.message || "Erro ao incrementar uso do template" });
    }
  }),

  archiveTemplate: asyncHandler(async (req: Request, res: Response) => {
    try {
      const { id } = req.params;
      const archivedBy = req.user?.uid;
      const reason = (req.body.reason as string) || undefined;
      const tpl = await TemplateDisciplineService.archiveTemplateService(id, archivedBy, reason);
      return handleSuccess({ res, data: tpl, message: "Template arquivado", type: "template" });
    } catch (err: any) {
      return handleError({ res, status: err.statusCode || 500, error: err.message || "Erro ao arquivar template" });
    }
  }),

  unarchiveTemplate: asyncHandler(async (req: Request, res: Response) => {
    try {
      const { id } = req.params;
      const tpl = await TemplateDisciplineService.unarchiveTemplateService(id);
      return handleSuccess({ res, data: tpl, message: "Template desarquivado", type: "template" });
    } catch (err: any) {
      return handleError({ res, status: err.statusCode || 500, error: err.message || "Erro ao desarquivar template" });
    }
  }),

  deleteTemplate: asyncHandler(async (req: Request, res: Response) => {
    try {
      const { id } = req.params;
      const hard = req.query.hard === "true";
      const deletedBy = req.user?.uid;
      await TemplateDisciplineService.deleteTemplateService(id, deletedBy, hard);
      return handleSuccess({ res, message: "Template removido" });
    } catch (err: any) {
      return handleError({ res, status: err.statusCode || 500, error: err.message || "Erro ao deletar template" });
    }
  }),
};
