import { Request, Response } from "express";
import { asyncHandler } from "@utils/handlers/async/asyncHandler";
import { handleError, handleSuccess } from "@utils/handlers/response/responseHandler";
import { FormService } from "../services/form.services";
import { ForbiddenError } from "@utils/errors";
import { getFormVideoPlayback } from "../services/formVideoPlayback.service";
import { FormTemplateService } from "@domains/templates/form/services/form-template.service";
import { AttachToEventsDto, BulkFormIdsDto, CreateFormDto, DuplicateFormDto, UpdateFormDto } from "../dtos/form.dto";
import { UseFormTemplateDto } from "@domains/templates/form/dtos/form-template.dto";
import { parsePageLimit } from "@utils/helpers/parse/query/parsePagination.helper";
import { parseIdsFilter } from "@utils/helpers/parse/query/parseIdsFilter.helper";

/**
 * Rotas de forms `single` — biblioteca pessoal do usuário autenticado,
 * montadas em `/forms` (fora do contexto de evento). Só o dono acessa —
 * `FormService.assertCanEditForm` garante isso em cada handler.
 */
export const formController = {
  // Parse fora do try: ZodError deve propagar para o errorManagementMiddleware
  // (400 com mensagens por campo), não virar 500 genérico no catch abaixo.
  createForm: asyncHandler(async (req: Request, res: Response) => {
    const dto = CreateFormDto.parse(req.body);
    const uid = req.user!.uid;
    const created = await FormService.createFormService({
      ...dto,
      type: "single",
      ownerId: uid,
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
    const uid = req.user!.uid;
    const { page, limit } = parsePageLimit(req);
    const search = (req.query.search as string) || "";
    const status = (req.query.status as string) || null;
    const result = await FormService.listFormsService({
      search,
      type: "single",
      ownerId: uid,
      status,
      page,
      limit,
    });
    return handleSuccess({
      res,
      message: "Formulários listados",
      data: result.items,
      meta: { page: result.page, limit: result.limit, total: result.total, totalPages: result.totalPages },
      type: "form",
    });
  }),

  // GET /forms/me?scope=individual|project|all|mine|public|worked&excludeFormId=&search=&status=&sort=&page=&limit=
  retrieveMyForms: asyncHandler(async (req: Request, res: Response) => {
    const uid = req.user!.uid;
    const { page, limit } = parsePageLimit(req);
    const scopeRaw = (req.query.scope as string) || "individual";
    const scope = (["individual", "project", "all", "mine", "public", "worked"] as const).find((s) => s === scopeRaw) ?? "individual";
    const search = (req.query.search as string) || "";
    const status = (req.query.status as string) || null;
    const sort = (req.query.sort as string) || null;
    const editedByMe = req.query.editedByMe === "true";
    const editingNow = req.query.editingNow === "true";
    const withOpenRevision = req.query.withOpenRevision === "true";
    const excludeFormId = (req.query.excludeFormId as string) || null;
    const result = await FormService.listMyFormsService({ uid, scope, search, status, sort, page, limit, editedByMe, editingNow, withOpenRevision, excludeFormId });
    return handleSuccess({
      res,
      message: "Formulários listados",
      data: result.items,
      meta: { page: result.page, limit: result.limit, total: result.total, totalPages: result.totalPages, counts: result.counts, statusCounts: result.statusCounts },
      type: "form",
    });
  }),

  // GET /forms/recent — feed global de "editados recentemente"; privados só aparecem para dono/criador/editor
  retrieveRecentForms: asyncHandler(async (req: Request, res: Response) => {
    const rawLimit = Number(req.query.limit);
    const limit = Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(rawLimit, 50) : 10;
    const uid = req.user!.uid;
    const items = await FormService.listRecentFormsService(limit, uid);
    return handleSuccess({ res, message: "Formulários recentes listados", data: items, type: "form" });
  }),

  // GET /forms/importable-recent?page=&limit=&search= — "Recentes" da sidebar de Importar Questões: só forms próprios + de eventos onde o usuário é membro
  retrieveImportableRecentForms: asyncHandler(async (req: Request, res: Response) => {
    const uid = req.user!.uid;
    const { page, limit } = parsePageLimit(req);
    const search = (req.query.search as string) || "";
    const excludeFormId = (req.query.excludeFormId as string) || null;
    const result = await FormService.listImportableFormsService({ uid, search, page, limit, excludeFormId });
    return handleSuccess({
      res,
      message: "Formulários recentes para importação listados",
      data: result.items,
      meta: { page: result.page, limit: result.limit, total: result.total, totalPages: result.totalPages },
      type: "form",
    });
  }),

  // GET /forms/importable-events?page=&limit=&search= — "Eventos" da sidebar de Importar Questões: eventos do usuário com preview capado de forms
  retrieveImportableEventFolders: asyncHandler(async (req: Request, res: Response) => {
    const uid = req.user!.uid;
    const { page, limit } = parsePageLimit(req);
    const search = (req.query.search as string) || "";
    const excludeFormId = (req.query.excludeFormId as string) || null;
    const result = await FormService.listImportableEventFoldersService({ uid, search, page, limit, excludeFormId });
    return handleSuccess({
      res,
      message: "Eventos para importação listados",
      data: result.items,
      meta: { page: result.page, limit: result.limit, total: result.total, totalPages: result.totalPages },
      type: "event",
    });
  }),

  // GET /forms/import-items?ids=id1,id2 — itens (seções/conteúdo) só, sem o form inteiro, pra sidebar de Importar Questões
  retrieveFormItemsForImport: asyncHandler(async (req: Request, res: Response) => {
    const uid = req.user!.uid;
    const ids = parseIdsFilter(req);
    if (!ids) {
      return handleSuccess({ res, message: "Nenhum id informado", data: [], type: "form" });
    }
    const items = await FormService.listFormItemsForImportService(ids, uid);
    return handleSuccess({ res, message: "Itens dos formulários listados", data: items, type: "form" });
  }),

  // GET /forms/overview — painel da FormsOverviewPage ("Meus Formulários"), escopadas ao usuário autenticado
  retrieveFormsOverview: asyncHandler(async (req: Request, res: Response) => {
    const uid = req.user!.uid;
    const overview = await FormService.getFormsOverviewService(uid);
    return handleSuccess({ res, message: "Resumo dos formulários", data: overview });
  }),

  // GET /forms/presence?ids=a,b — quem está editando cada form agora (só forms que o usuário pode ver)
  retrieveFormsPresence: asyncHandler(async (req: Request, res: Response) => {
    const ids = typeof req.query.ids === "string" ? req.query.ids.split(",").filter(Boolean) : [];
    const data = await FormService.getFormsPresenceService(req.user!.uid, ids);
    return handleSuccess({ res, message: "Presença dos formulários", data });
  }),

  // GET /forms/presence/editing-now — forms que o usuário editou com outras pessoas editando agora
  retrieveFormsEditingNow: asyncHandler(async (req: Request, res: Response) => {
    const data = await FormService.getFormsEditingNowService(req.user!.uid);
    return handleSuccess({ res, message: "Formulários sendo editados agora", data });
  }),

  // GET /forms/builder-stats — stats do banner do Form Builder overview
  retrieveBuilderStats: asyncHandler(async (req: Request, res: Response) => {
    const uid = req.user!.uid;
    const stats = await FormService.getFormBuilderStatsService(uid);
    return handleSuccess({ res, message: "Estatísticas do Form Builder", data: stats });
  }),

  // URL assinada de um vídeo do form (mesma regra de acesso de `retrieveFormById`).
  getVideoUrl: asyncHandler(async (req: Request, res: Response) => {
    const form = await FormService.assertFormViewAccess(req.params.id, req.user!.uid);
    const result = await getFormVideoPlayback(form.sections, req.params.videoFile);
    return handleSuccess({ res, data: result });
  }),

  retrieveFormById: asyncHandler(async (req: Request, res: Response) => {
    const { id } = req.params;
    const uid = req.user!.uid;
    const form = await FormService.assertFormViewAccess(id, uid);
    return handleSuccess({ res, message: "Formulário encontrado", data: form, type: "form" });
  }),

  // Parse fora do try: ZodError deve propagar para o errorManagementMiddleware
  // (400 com mensagens por campo), não virar 500 genérico no catch abaixo.
  updateForm: asyncHandler(async (req: Request, res: Response) => {
    const dto = UpdateFormDto.parse(req.body);
    const { id } = req.params;
    const uid = req.user!.uid;
    await FormService.assertFormEventOpen(await FormService.assertCanEditForm(id, uid));
    const updated = await FormService.updateFormService(id, dto, uid);
    return handleSuccess({ res, message: "Formulário atualizado", data: updated, type: "form" });
  }),

  deleteForm: asyncHandler(async (req: Request, res: Response) => {
    const { id } = req.params;
    const uid = req.user!.uid;
    await FormService.assertFormEventOpen(await FormService.assertCanEditForm(id, uid));
    await FormService.deleteFormService(id, uid);
    return handleSuccess({ res, message: "Formulário movido para a lixeira" });
  }),

  saveAsTemplate: asyncHandler(async (req: Request, res: Response) => {
    const { id } = req.params;
    const uid = req.user!.uid;
    await FormService.assertFormViewAccess(id, uid);
    const template = await FormTemplateService.promoteFormToTemplateService(id, uid);
    return handleSuccess({ res, status: 201, message: "Formulário salvo como template", data: template, type: "form-template" });
  }),

  // Parse fora do try: ZodError deve propagar para o errorManagementMiddleware
  // (400 com mensagens por campo), não virar 500 genérico no catch abaixo.
  useTemplate: asyncHandler(async (req: Request, res: Response) => {
    const dto = UseFormTemplateDto.parse(req.body);
    const { templateId } = req.params;
    const uid = req.user!.uid;
    const created = await FormTemplateService.useFormTemplateService(
      templateId,
      { type: "single", ownerId: uid },
      uid,
      req.user!.role === "administrador",
    );
    const result = dto.title ? await FormService.updateFormService(created.id, { title: dto.title }, uid) : created;
    return handleSuccess({ res, status: 201, message: "Formulário criado a partir do template", data: result, type: "form" });
  }),

  // Parse fora do try: ZodError deve propagar para o errorManagementMiddleware
  // (400 com mensagens por campo), não virar 500 genérico no catch abaixo.
  duplicateForm: asyncHandler(async (req: Request, res: Response) => {
    const dto = DuplicateFormDto.parse(req.body);
    const { id } = req.params;
    const uid = req.user!.uid;
    await FormService.assertCanEditForm(id, uid);
    const duplicated = await FormService.duplicateFormService(
      id,
      { type: "single", ownerId: uid },
      dto.title,
      uid,
    );
    return handleSuccess({ res, status: 201, message: "Formulário duplicado", data: duplicated, type: "form" });
  }),

  // POST /forms/:id/duplicate-into-mine — copia um form public/unlisted de outro dono pra biblioteca do requester
  duplicateIntoMine: asyncHandler(async (req: Request, res: Response) => {
    const dto = DuplicateFormDto.parse(req.body);
    const { id } = req.params;
    const uid = req.user!.uid;
    const source = await FormService.assertFormViewAccess(id, uid);
    if (source.type !== "single") {
      return handleError({ res, status: 400, error: "Só é possível duplicar formulários individuais." });
    }
    const duplicated = await FormService.duplicateFormService(
      id,
      { type: "single", ownerId: uid },
      dto.title,
      uid,
    );
    return handleSuccess({ res, status: 201, message: "Formulário duplicado", data: duplicated, type: "form" });
  }),

  publishForm: asyncHandler(async (req: Request, res: Response) => {
    const { id } = req.params;
    const uid = req.user!.uid;
    await FormService.assertFormEventOpen(await FormService.assertCanEditForm(id, uid));
    const updated = await FormService.publishFormService(id, uid);
    return handleSuccess({ res, message: "Formulário publicado", data: updated, type: "form" });
  }),

  unpublishForm: asyncHandler(async (req: Request, res: Response) => {
    const { id } = req.params;
    const uid = req.user!.uid;
    await FormService.assertFormEventOpen(await FormService.assertCanEditForm(id, uid));
    const updated = await FormService.unpublishFormService(id, uid);
    return handleSuccess({ res, message: "Formulário despublicado", data: updated, type: "form" });
  }),

  archiveForm: asyncHandler(async (req: Request, res: Response) => {
    const { id } = req.params;
    const uid = req.user!.uid;
    await FormService.assertFormEventOpen(await FormService.assertCanEditForm(id, uid));
    const updated = await FormService.archiveFormService(id, uid);
    return handleSuccess({ res, message: "Formulário arquivado", data: updated, type: "form" });
  }),

  restoreForm: asyncHandler(async (req: Request, res: Response) => {
    const { id } = req.params;
    const uid = req.user!.uid;
    const form = await FormService.assertCanEditForm(id, uid);
    // Form de evento restaura pela rota do evento (canManageResources + evento aberto), nunca por aqui.
    if (form.type !== "single") throw new ForbiddenError("Restaure este formulário pela página do evento.");
    const updated = await FormService.restoreFormService(id, uid);
    return handleSuccess({ res, message: "Formulário restaurado", data: updated, type: "form" });
  }),

  // POST /forms/restore — desarquivar em lote só forms individuais; cada um falha isolado
  restoreManyForms: asyncHandler(async (req: Request, res: Response) => {
    const uid = req.user!.uid;
    const { ids } = BulkFormIdsDto.parse(req.body);
    const result = await FormService.restoreManyMyFormsService(ids, uid);
    return handleSuccess({
      res,
      message: `${result.restored.length} formulário(s) desarquivado(s)${result.failed.length ? `, ${result.failed.length} falharam` : ""}`,
      data: result,
      type: "form",
    });
  }),

  // POST /forms/:id/attach-to-events — vincula (cópia independente) um form individual do dono a N eventos
  attachToEvents: asyncHandler(async (req: Request, res: Response) => {
    const dto = AttachToEventsDto.parse(req.body);
    const { id } = req.params;
    const uid = req.user!.uid;
    const results = await FormService.attachFormToEventsService(id, dto.eventIds, uid);
    return handleSuccess({ res, status: 201, message: "Formulário vinculado aos eventos selecionados", data: results });
  }),

  // POST /forms/:id/view-link — get-or-create do link de visualização (RDN-3M §6)
  createOrGetViewLink: asyncHandler(async (req: Request, res: Response) => {
    const { id } = req.params;
    const uid = req.user!.uid;
    const viewToken = await FormService.getOrCreateViewLinkService(id, uid);
    return handleSuccess({ res, message: "Link de visualização disponível", data: { viewToken } });
  }),

  // POST /forms/:id/view-link/regenerate — invalida o link atual e gera outro
  regenerateViewLink: asyncHandler(async (req: Request, res: Response) => {
    const { id } = req.params;
    const uid = req.user!.uid;
    const viewToken = await FormService.regenerateViewLinkService(id, uid);
    return handleSuccess({ res, message: "Link de visualização regenerado", data: { viewToken } });
  }),

  // DELETE /forms/:id/view-link — revoga o link de visualização
  deleteViewLink: asyncHandler(async (req: Request, res: Response) => {
    const { id } = req.params;
    const uid = req.user!.uid;
    await FormService.revokeViewLinkService(id, uid);
    return handleSuccess({ res, message: "Link de visualização removido" });
  }),

  // GET /forms/view/:viewToken — resolve o form pelo link (autenticado, qualquer status)
  retrieveFormByViewToken: asyncHandler(async (req: Request, res: Response) => {
    const { viewToken } = req.params;
    const form = await FormService.getFormByViewTokenService(viewToken);
    return handleSuccess({ res, message: "Formulário encontrado", data: form, type: "form" });
  }),
};
