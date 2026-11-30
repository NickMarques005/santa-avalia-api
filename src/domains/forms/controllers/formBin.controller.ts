import { Request, Response } from "express";
import { asyncHandler } from "@utils/handlers/async/asyncHandler";
import { handleSuccess } from "@utils/handlers/response/responseHandler";
import { parsePageLimit } from "@utils/helpers/parse/query/parsePagination.helper";
import { BulkFormIdsDto } from "../dtos/form.dto";
import { FormBinService, type FormBinScope } from "../services/formBin.service";
import type { FormBinSort } from "../repositories/formBin.repository";

// Lixeira de formulários. Montado duas vezes: `/forms/bin` (biblioteca: forms individuais do usuário) e
// `/events/:eventId/forms/bin` (evento: permissão e evento aberto garantidos pelos middlewares da rota).
const scopeFrom = (req: Request): FormBinScope =>
  req.params.eventId
    ? { type: "event", eventId: req.params.eventId, uid: req.user!.uid }
    : { type: "library", uid: req.user!.uid };

export const formBinController = {
  list: asyncHandler(async (req: Request, res: Response) => {
    const { page, limit } = parsePageLimit(req);
    const result = await FormBinService.list(scopeFrom(req), {
      search: (req.query.search as string) || "",
      sort: (req.query.sort as FormBinSort) || "recent",
      page,
      limit,
    });
    return handleSuccess({
      res,
      message: "Lixeira de formulários listada",
      data: result.items,
      meta: { page: result.page, limit: result.limit, total: result.total, totalPages: result.totalPages, stats: result.stats },
      type: "form",
    });
  }),

  restore: asyncHandler(async (req: Request, res: Response) => {
    await FormBinService.restoreOne(scopeFrom(req), req.params.id);
    return handleSuccess({ res, message: "Formulário restaurado como rascunho" });
  }),

  restoreMany: asyncHandler(async (req: Request, res: Response) => {
    const { ids } = BulkFormIdsDto.parse(req.body);
    const result = await FormBinService.restoreMany(scopeFrom(req), ids);
    return handleSuccess({ res, message: `${result.restoredCount} formulário(s) restaurado(s)`, data: result });
  }),

  restoreAll: asyncHandler(async (req: Request, res: Response) => {
    const result = await FormBinService.restoreAll(scopeFrom(req));
    return handleSuccess({ res, message: `${result.restoredCount} formulário(s) restaurado(s)`, data: result });
  }),

  permanentDelete: asyncHandler(async (req: Request, res: Response) => {
    const result = await FormBinService.permanentDeleteOne(scopeFrom(req), req.params.id);
    return handleSuccess({ res, message: "Formulário excluído definitivamente", data: result });
  }),

  permanentDeleteMany: asyncHandler(async (req: Request, res: Response) => {
    const { ids } = BulkFormIdsDto.parse(req.body);
    const result = await FormBinService.permanentDeleteMany(scopeFrom(req), ids);
    return handleSuccess({ res, message: `${result.deletedCount} formulário(s) excluído(s) definitivamente`, data: result });
  }),

  emptyBin: asyncHandler(async (req: Request, res: Response) => {
    const result = await FormBinService.emptyBin(scopeFrom(req));
    return handleSuccess({ res, message: "Lixeira esvaziada", data: result });
  }),
};
