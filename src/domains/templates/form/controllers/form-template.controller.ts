import { Request, Response } from "express";
import { asyncHandler } from "@utils/handlers/async/asyncHandler";
import { handleSuccess } from "@utils/handlers/response/responseHandler";
import { FormTemplateService } from "../services/form-template.service";
import {
  BulkTemplateIdsDto,
  CreateFormTemplateDto,
  UpdateFormTemplateDto,
} from "../dtos/form-template.dto";
import { TemplateVisibilityDto } from "@domains/templates/shared/templateVisibility.dto";
import { parsePageLimit } from "@utils/helpers/parse/query/parsePagination.helper";
import { parseIdsFilter } from "@utils/helpers/parse/query/parseIdsFilter.helper";

const isAdmin = (req: Request) => req.user?.role === "administrador";

// Erros (Zod, HttpError, Mongoose CastError em "id" inválido/undefined, etc.)
// não são tratados aqui — o asyncHandler repassa qualquer rejeição pro
// errorManagementMiddleware, que já sabe classificar cada tipo (ver
// middlewares/errorManagement.middleware.ts). Um try/catch local aqui
// mascararia tudo isso como 500 genérico.
export const formTemplateController = {
  createTemplate: asyncHandler(async (req: Request, res: Response) => {
    const uid = req.user!.uid;
    const dto = CreateFormTemplateDto.parse(req.body);
    const created = await FormTemplateService.createFormTemplateService({
      ...dto,
      ownerId: uid,
    });
    return handleSuccess({
      res,
      status: 201,
      message: "Template criado",
      data: created,
      type: "form-template",
    });
  }),

  listTemplates: asyncHandler(async (req: Request, res: Response) => {
    const uid = req.user!.uid;
    const { page, limit } = parsePageLimit(req);
    const search = (req.query.search as string) || "";
    const includeArchived = (req.query.includeArchived as string) === "true";
    const tags = req.query.tags
      ? Array.isArray(req.query.tags)
        ? (req.query.tags as string[])
        : (req.query.tags as string).split(",")
      : undefined;
    const sort = (req.query.sort as string) || undefined;
    const ownershipRaw = req.query.ownership as string | undefined;
    const ownership = ownershipRaw === "mine" ? "mine" : "all";
    const result = await FormTemplateService.listFormTemplatesService({
      search,
      tags,
      requesterId: uid,
      isAdmin: isAdmin(req),
      includeArchived,
      ownership,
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
      type: "form-template",
    });
  }),

  // GET /templates/forms/import-items?ids=a,b — só as seções dos templates, para o Importar Questões
  retrieveTemplateItemsForImport: asyncHandler(async (req: Request, res: Response) => {
    const ids = parseIdsFilter(req);
    if (!ids) return handleSuccess({ res, message: "Nenhum id informado", data: [], type: "form-template" });
    const items = await FormTemplateService.listFormTemplateItemsForImportService(ids, req.user!.uid, isAdmin(req));
    return handleSuccess({ res, message: "Itens dos templates listados", data: items, type: "form-template" });
  }),

  getTemplateById: asyncHandler(async (req: Request, res: Response) => {
    const { id } = req.params;
    const uid = req.user!.uid;
    const template = await FormTemplateService.getVisibleFormTemplateService(
      id,
      uid,
      isAdmin(req),
    );
    return handleSuccess({
      res,
      message: "Template encontrado",
      data: template,
      type: "form-template",
    });
  }),

  updateTemplate: asyncHandler(async (req: Request, res: Response) => {
    const { id } = req.params;
    const uid = req.user!.uid;
    const dto = UpdateFormTemplateDto.parse(req.body);
    const updated = await FormTemplateService.updateFormTemplateService(
      id,
      dto,
      uid,
      isAdmin(req),
    );
    return handleSuccess({
      res,
      message: "Template atualizado",
      data: updated,
      type: "form-template",
    });
  }),

  setVisibility: asyncHandler(async (req: Request, res: Response) => {
    const { id } = req.params;
    const uid = req.user!.uid;
    const { visibility } = TemplateVisibilityDto.parse(req.body);
    const updated = await FormTemplateService.setVisibilityService(
      id,
      visibility,
      uid,
      isAdmin(req),
    );
    return handleSuccess({
      res,
      message: "Visibilidade do template atualizada",
      data: updated,
      type: "form-template",
    });
  }),

  archiveTemplate: asyncHandler(async (req: Request, res: Response) => {
    const { id } = req.params;
    const uid = req.user!.uid;
    const updated = await FormTemplateService.archiveFormTemplateService(
      id,
      uid,
      isAdmin(req),
    );
    return handleSuccess({
      res,
      message: "Template arquivado",
      data: updated,
      type: "form-template",
    });
  }),

  unarchiveTemplate: asyncHandler(async (req: Request, res: Response) => {
    const { id } = req.params;
    const uid = req.user!.uid;
    const updated = await FormTemplateService.unarchiveFormTemplateService(
      id,
      uid,
      isAdmin(req),
    );
    return handleSuccess({
      res,
      message: "Template desarquivado",
      data: updated,
      type: "form-template",
    });
  }),

  incrementUsage: asyncHandler(async (req: Request, res: Response) => {
    const { id } = req.params;
    const updated =
      await FormTemplateService.incrementFormTemplateUsageService(id);
    return handleSuccess({
      res,
      message: "Uso do template incrementado",
      data: updated,
      type: "form-template",
    });
  }),

  deleteTemplate: asyncHandler(async (req: Request, res: Response) => {
    const { id } = req.params;
    const hard = req.query.hard === "true";
    const uid = req.user!.uid;
    await FormTemplateService.deleteFormTemplateService(
      id,
      uid,
      isAdmin(req),
      hard,
    );
    return handleSuccess({ res, message: "Template removido" });
  }),

  duplicateTemplate: asyncHandler(async (req: Request, res: Response) => {
    const { id } = req.params;
    const uid = req.user!.uid;
    const duplicated = await FormTemplateService.duplicateFormTemplateService(
      id,
      uid,
      isAdmin(req),
    );
    return handleSuccess({
      res,
      status: 201,
      message: "Template duplicado",
      data: duplicated,
      type: "form-template",
    });
  }),

  bulkArchiveTemplates: asyncHandler(async (req: Request, res: Response) => {
    const uid = req.user!.uid;
    const { ids } = BulkTemplateIdsDto.parse(req.body);
    const result = await FormTemplateService.bulkArchiveFormTemplatesService(
      ids,
      uid,
      isAdmin(req),
    );
    return handleSuccess({
      res,
      message: `${result.archived?.length ?? 0} template(s) arquivado(s)${result.failed.length ? `, ${result.failed.length} falharam` : ""}`,
      data: result,
      type: "form-template",
    });
  }),

  bulkDeleteTemplates: asyncHandler(async (req: Request, res: Response) => {
    const uid = req.user!.uid;
    const hard = req.query.hard === "true";
    const { ids } = BulkTemplateIdsDto.parse(req.body);
    const result = await FormTemplateService.bulkDeleteFormTemplatesService(
      ids,
      uid,
      isAdmin(req),
      hard,
    );
    return handleSuccess({
      res,
      message: `${result.deleted?.length ?? 0} template(s) removido(s)${result.failed.length ? `, ${result.failed.length} falharam` : ""}`,
      data: result,
      type: "form-template",
    });
  }),
};
