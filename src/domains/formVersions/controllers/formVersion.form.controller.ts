import { Request, Response } from "express";
import { asyncHandler } from "@utils/handlers/async/asyncHandler";
import { handleSuccess } from "@utils/handlers/response/responseHandler";
import { FormService } from "@domains/forms/services/form.services";
import { FormVersionService } from "../services/formVersion.service";
import { CreateFormVersionDto } from "../dtos/formVersion.dto";
import { parsePageLimit } from "@utils/helpers/parse/query/parsePagination.helper";

/** Mounted em /forms/:id/versions — forms `single`, ownership garantida aqui em todo handler. */
export const formVersionFormController = {
  // Parse fora do try: ZodError deve propagar para o errorManagementMiddleware
  // (400 com mensagens por campo), não virar 500 genérico no catch abaixo.
  createVersion: asyncHandler(async (req: Request, res: Response) => {
    const dto = CreateFormVersionDto.parse(req.body);
    const { id } = req.params;
    const uid = req.user!.uid;
    await FormService.assertSingleFormOwnership(id, uid);
    const { item, created } = await FormVersionService.createFormVersionService(id, dto, uid);
    return handleSuccess({
      res,
      status: created ? 201 : 200,
      message: created ? "Versão criada" : "Versão mais recente reaproveitada",
      // `created` explícito no corpo — o frontend usa isso (não o status
      // HTTP) pra decidir se acende o indicador de "nova versão criada".
      // `item` pode ser `null` quando não havia versão anterior e o
      // trigger foi ignorado (throttle ou versionamento automático desligado).
      data: { item, created },
      type: "form-version",
    });
  }),

  listVersions: asyncHandler(async (req: Request, res: Response) => {
    const { id } = req.params;
    const uid = req.user!.uid;
    await FormService.assertSingleFormOwnership(id, uid);
    const { page, limit } = parsePageLimit(req);
    const result = await FormVersionService.listFormVersionsService(id, page, limit);
    return handleSuccess({
      res,
      message: "Versões listadas",
      data: result.items,
      meta: { page: result.page, limit: result.limit, total: result.total, totalPages: result.totalPages },
      type: "form-version",
    });
  }),

  retrieveVersionById: asyncHandler(async (req: Request, res: Response) => {
    const { id, versionId } = req.params;
    const uid = req.user!.uid;
    await FormService.assertSingleFormOwnership(id, uid);
    const version = await FormVersionService.getFormVersionByIdService(id, versionId);
    return handleSuccess({ res, message: "Versão encontrada", data: version, type: "form-version" });
  }),

  restoreVersion: asyncHandler(async (req: Request, res: Response) => {
    const { id, versionId } = req.params;
    const uid = req.user!.uid;
    await FormService.assertSingleFormOwnership(id, uid);
    const restored = await FormVersionService.restoreFormVersionService(id, versionId, uid);
    return handleSuccess({ res, message: "Formulário restaurado a partir da versão", data: restored, type: "form" });
  }),

  deleteVersion: asyncHandler(async (req: Request, res: Response) => {
    const { id, versionId } = req.params;
    const uid = req.user!.uid;
    await FormService.assertSingleFormOwnership(id, uid);
    await FormVersionService.deleteFormVersionService(id, versionId);
    return handleSuccess({ res, message: "Versão excluída" });
  }),

  clearVersions: asyncHandler(async (req: Request, res: Response) => {
    const { id } = req.params;
    const uid = req.user!.uid;
    await FormService.assertSingleFormOwnership(id, uid);
    await FormVersionService.clearFormVersionsService(id);
    return handleSuccess({ res, message: "Histórico de versões limpo" });
  }),
};
