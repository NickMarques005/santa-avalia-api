import { Request, Response } from "express";
import { asyncHandler } from "@utils/handlers/async/asyncHandler";
import { handleSuccess } from "@utils/handlers/response/responseHandler";
import { FormService } from "../services/form.services";
import { getFormVideoPlayback } from "../services/formVideoPlayback.service";
import { FormTemplateService } from "@domains/templates/form/services/form-template.service";
import { BulkFormIdsDto, CreateFormDto, DuplicateFormDto, FromOwnFormDto, UpdateFormDto } from "../dtos/form.dto";
import { ApplyFormTemplateDto, UseFormTemplateDto } from "@domains/templates/form/dtos/form-template.dto";
import { parsePageLimit } from "@utils/helpers/parse/query/parsePagination.helper";
import { parseIdsFilter } from "@utils/helpers/parse/query/parseIdsFilter.helper";

/**
 * Rotas de forms `event` — montadas em `/events/:eventId/forms`. Permissão
 * de escrita já garantida pelo middleware de rota (loadEvent +
 * requireEventPermission), igual Discipline/Project — mas isso só confirma
 * que o usuário pode gerenciar recursos do evento `:eventId`, não que o form
 * `:id` pertence a esse evento. `FormService.assertEventFormOwnership`
 * garante isso em todo handler que recebe um `:id` de form.
 */
export const formEventController = {
  // Parse fora do try: ZodError deve propagar para o errorManagementMiddleware
  // (400 com mensagens por campo), não virar 500 genérico no catch abaixo.
  createForm: asyncHandler(async (req: Request, res: Response) => {
    const eventId = req.params.eventId;
    const uid = req.user!.uid;
    const dto = CreateFormDto.parse(req.body);
    const created = await FormService.createFormService({
      ...dto,
      type: "event",
      eventId,
      createdBy: uid,
    });
    return handleSuccess({
      res,
      status: 201,
      message: "Formulário criado com sucesso",
      data: created,
      type: "form",
    });
  }),

  retrieveAllForms: asyncHandler(async (req: Request, res: Response) => {
    const eventId = req.params.eventId;
    const ids = parseIdsFilter(req);
    const { page, limit } = ids ? { page: 1, limit: ids.length } : parsePageLimit(req);
    const search = (req.query.search as string) || "";
    const rawStatus = (req.query.status as string) || null;
    const status = !rawStatus || rawStatus === "all" ? null : rawStatus;
    const sort = (req.query.sort as string) || null;
    const needsAttention = req.query.needsAttention === "true";
    const result = await FormService.listFormsService({
      search,
      type: "event",
      eventId,
      status,
      sort,
      needsAttention,
      page,
      limit,
      ids,
    });
    return handleSuccess({
      res,
      message: "Formulários listados",
      data: result.items,
      meta: {
        page: result.page,
        limit: result.limit,
        total: result.total,
        totalPages: result.totalPages,
        // Total do evento, independente dos filtros (mesmo padrão de meta.counts das outras listagens)
        ...(result.attentionTotal !== undefined && { counts: { attention: result.attentionTotal } }),
      },
      type: "form",
    });
  }),

  // URL assinada de um vídeo do form (exige o form do evento; mesma leitura de `retrieveFormById`).
  getVideoUrl: asyncHandler(async (req: Request, res: Response) => {
    const form = await FormService.assertEventFormOwnership(req.params.id, req.params.eventId);
    const result = await getFormVideoPlayback(form.sections, req.params.videoFile);
    return handleSuccess({ res, data: result });
  }),

  retrieveFormById: asyncHandler(async (req: Request, res: Response) => {
    const { id } = req.params;
    const form = await FormService.getFormDetailService(id, req.params.eventId);
    return handleSuccess({ res, message: "Formulário encontrado", data: form, type: "form" });
  }),

  // Parse fora do try: ZodError deve propagar para o errorManagementMiddleware
  // (400 com mensagens por campo), não virar 500 genérico no catch abaixo.
  updateForm: asyncHandler(async (req: Request, res: Response) => {
    const dto = UpdateFormDto.parse(req.body);
    const { id } = req.params;
    const uid = req.user!.uid;
    await FormService.assertEventFormOwnership(id, req.params.eventId);
    const updated = await FormService.updateFormService(id, dto, uid);
    return handleSuccess({ res, message: "Formulário atualizado", data: updated, type: "form" });
  }),

  deleteForm: asyncHandler(async (req: Request, res: Response) => {
    const { id } = req.params;
    const uid = req.user!.uid;
    await FormService.assertEventFormOwnership(id, req.params.eventId);
    await FormService.deleteFormService(id, uid);
    return handleSuccess({ res, message: "Formulário movido para a lixeira" });
  }),

  // Bulk-delete: 1 endpoint só, nunca o frontend chamando deleteForm em loop.
  deleteManyForms: asyncHandler(async (req: Request, res: Response) => {
    const eventId = req.params.eventId;
    const uid = req.user!.uid;
    const { ids } = BulkFormIdsDto.parse(req.body);
    const result = await FormService.deleteManyFormsService(ids, eventId, uid);
    return handleSuccess({
      res,
      message: `${result.deleted.length} formulário(s) removido(s)${result.failed.length ? `, ${result.failed.length} falharam` : ""}`,
      data: result,
      type: "form",
    });
  }),

  // Parse fora do try: ZodError deve propagar para o errorManagementMiddleware
  // (400 com mensagens por campo), não virar 500 genérico no catch abaixo.
  useTemplate: asyncHandler(async (req: Request, res: Response) => {
    const dto = UseFormTemplateDto.parse(req.body);
    const eventId = req.params.eventId;
    const { templateId } = req.params;
    const uid = req.user!.uid;
    const created = await FormTemplateService.useFormTemplateService(
      templateId,
      { type: "event", eventId },
      uid,
      req.user!.role === "administrador",
    );
    const result = dto.title ? await FormService.updateFormService(created.id, { title: dto.title }, uid) : created;
    return handleSuccess({ res, status: 201, message: "Formulário criado a partir do template", data: result, type: "form" });
  }),

  // Parse fora do try: ZodError deve propagar para o errorManagementMiddleware
  // (400 com mensagens por campo), não virar 500 genérico no catch abaixo.
  // POST /events/:eventId/forms/from-own — cria form `event` a partir de um form `single` do próprio requester
  createFromOwnForm: asyncHandler(async (req: Request, res: Response) => {
    const dto = FromOwnFormDto.parse(req.body);
    const eventId = req.params.eventId;
    const uid = req.user!.uid;
    await FormService.assertCanEditForm(dto.sourceFormId, uid);
    const created = await FormService.duplicateFormService(
      dto.sourceFormId,
      { type: "event", eventId },
      undefined,
      uid,
    );
    return handleSuccess({ res, status: 201, message: "Formulário criado a partir do seu formulário", data: created, type: "form" });
  }),

  // Parse fora do try: ZodError deve propagar para o errorManagementMiddleware
  // (400 com mensagens por campo), não virar 500 genérico no catch abaixo.
  applyTemplate: asyncHandler(async (req: Request, res: Response) => {
    const { templateId } = ApplyFormTemplateDto.parse(req.body);
    const eventId = req.params.eventId;
    const uid = req.user!.uid;
    const created = await FormTemplateService.useFormTemplateService(
      templateId,
      { type: "event", eventId },
      uid,
      req.user!.role === "administrador",
    );
    return handleSuccess({ res, status: 201, message: "Formulário criado a partir do template", data: created, type: "form" });
  }),

  // Parse fora do try: ZodError deve propagar para o errorManagementMiddleware
  // (400 com mensagens por campo), não virar 500 genérico no catch abaixo.
  duplicateForm: asyncHandler(async (req: Request, res: Response) => {
    const dto = DuplicateFormDto.parse(req.body);
    const eventId = req.params.eventId;
    const { id } = req.params;
    const uid = req.user!.uid;
    await FormService.assertValidDuplicateSource(id, eventId, uid);
    const duplicated = await FormService.duplicateFormService(
      id,
      { type: "event", eventId },
      dto.title,
      uid,
    );
    return handleSuccess({ res, status: 201, message: "Formulário duplicado", data: duplicated, type: "form" });
  }),

  publishForm: asyncHandler(async (req: Request, res: Response) => {
    const { id } = req.params;
    const uid = req.user!.uid;
    await FormService.assertEventFormOwnership(id, req.params.eventId);
    const updated = await FormService.publishFormService(id, uid);
    return handleSuccess({ res, message: "Formulário publicado", data: updated, type: "form" });
  }),

  unpublishForm: asyncHandler(async (req: Request, res: Response) => {
    const { id } = req.params;
    const uid = req.user!.uid;
    await FormService.assertEventFormOwnership(id, req.params.eventId);
    const updated = await FormService.unpublishFormService(id, uid);
    return handleSuccess({ res, message: "Formulário despublicado", data: updated, type: "form" });
  }),

  archiveForm: asyncHandler(async (req: Request, res: Response) => {
    const { id } = req.params;
    const uid = req.user!.uid;
    await FormService.assertEventFormOwnership(id, req.params.eventId);
    const updated = await FormService.archiveFormService(id, uid);
    return handleSuccess({ res, message: "Formulário arquivado", data: updated, type: "form" });
  }),

  // Bulk-publish: 1 endpoint só; cada form passa pelas regras do publish singular e falha isolado.
  publishManyForms: asyncHandler(async (req: Request, res: Response) => {
    const eventId = req.params.eventId;
    const uid = req.user!.uid;
    const { ids } = BulkFormIdsDto.parse(req.body);
    const result = await FormService.publishManyFormsService(ids, eventId, uid);
    return handleSuccess({
      res,
      message: `${result.published.length} formulário(s) publicado(s)${result.failed.length ? `, ${result.failed.length} falharam` : ""}`,
      data: result,
      type: "form",
    });
  }),

  // Bulk-archive: 1 endpoint só, mesmo padrão de deleteManyForms.
  archiveManyForms: asyncHandler(async (req: Request, res: Response) => {
    const eventId = req.params.eventId;
    const uid = req.user!.uid;
    const { ids } = BulkFormIdsDto.parse(req.body);
    const result = await FormService.archiveManyFormsService(ids, eventId, uid);
    return handleSuccess({
      res,
      message: `${result.archived.length} formulário(s) arquivado(s)${result.failed.length ? `, ${result.failed.length} falharam` : ""}`,
      data: result,
      type: "form",
    });
  }),

  restoreForm: asyncHandler(async (req: Request, res: Response) => {
    const { id } = req.params;
    const uid = req.user!.uid;
    await FormService.assertEventFormOwnership(id, req.params.eventId);
    const updated = await FormService.restoreFormService(id, uid);
    return handleSuccess({ res, message: "Formulário restaurado", data: updated, type: "form" });
  }),

  // Desarquivar em lote: 1 endpoint só, mesmo padrão de archiveManyForms.
  restoreManyForms: asyncHandler(async (req: Request, res: Response) => {
    const eventId = req.params.eventId;
    const uid = req.user!.uid;
    const { ids } = BulkFormIdsDto.parse(req.body);
    const result = await FormService.restoreManyFormsService(ids, eventId, uid);
    return handleSuccess({
      res,
      message: `${result.restored.length} formulário(s) desarquivado(s)${result.failed.length ? `, ${result.failed.length} falharam` : ""}`,
      data: result,
      type: "form",
    });
  }),
};
