import { getPresentationsHomeService } from "../services/presentationHome.service";
import { Request, Response } from "express";
import { z } from "zod";
import { asyncHandler } from "@utils/handlers/async/asyncHandler";
import { handleSuccess } from "@utils/handlers/response/responseHandler";
import { parsePageLimit } from "@utils/helpers/parse/query/parsePagination.helper";
import * as presentationService from "../services/presentation.service";
import {
  listMyPresentationEvaluationsService,
  listPresentationEvaluationsService,
  listPresentationProjectProgressService,
  parseMyEvaluationsFilter,
} from "../services/presentationEvaluations.service";
import {
  PRESENTATION_RESULTS_SCOPES,
  buildPresentationResultsXlsx,
  getPresentationResultsService,
} from "../services/presentationResults.service";
import { controlPresentationEvaluationTimerService } from "../services/presentationTimer.service";
import {
  listOpenPresentationFormsService,
  releasePresentationClaimService,
} from "../services/presentationFormEvaluators.service";
import {
  createPresentationDisciplinesService,
  deletePresentationDisciplineService,
  setPresentationDisciplineProjectsService,
  updatePresentationDisciplineService,
} from "../services/presentationDisciplines.service";
import { CreateManyDisciplinesDto, UpdateDisciplineDto } from "@domains/discipline/dtos/discipline.dto";
import { LinkPresentationFormsDto, SetPresentationDisciplineProjectsDto, SyncPresentationFormsDto } from "../dtos/presentation-project.dto";
import { linkFormToPresentationProjectsService, syncPresentationFormsService } from "../services/presentation-project.service";
import {
  AddParticipantDto,
  CreatePresentationDto,
  UpdatePresentationDto,
  PresentationTurnDto,
} from "../dtos/presentation.dto";

const PresentationTimerDto = z.object({ action: z.enum(["start", "pause", "reset"]) });

export const presentationController = {
  // `?scope=mine&page&limit&filter` → só as minhas, paginadas; sem scope → lista completa (gestão: todas).
  listEvaluations: asyncHandler(async (req: Request, res: Response) => {
    if (req.query.scope === "mine") {
      const { page, limit } = parsePageLimit(req);
      const { items, meta } = await listMyPresentationEvaluationsService(req.user!.uid, req.params.id, {
        page,
        limit,
        filter: parseMyEvaluationsFilter(req.query.filter),
      });
      return handleSuccess({ res, data: items, type: "presentationEvaluation", meta });
    }
    const items = await listPresentationEvaluationsService(req.user!.uid, req.params.id);
    return handleSuccess({ res, data: items, type: "presentationEvaluation" });
  }),

  /** PATCH /:id/evaluations/:evaluationId/timer { action } — cronômetro da avaliação (avaliador; zerar: gestão). */
  controlEvaluationTimer: asyncHandler(async (req: Request, res: Response) => {
    const { action } = PresentationTimerDto.parse(req.body);
    const data = await controlPresentationEvaluationTimerService(req.user!.uid, req.params.id, req.params.evaluationId, action);
    return handleSuccess({ res, message: "Cronômetro atualizado.", data, type: "presentationEvaluation" });
  }),

  /** GET /:id/evaluations/open?page&limit — vínculos abertos (ninguém avaliando) para pegar. */
  listOpenForms: asyncHandler(async (req: Request, res: Response) => {
    const { page, limit } = parsePageLimit(req);
    const { items, meta } = await listOpenPresentationFormsService(req.user!.uid, req.params.id, { page, limit });
    return handleSuccess({ res, data: items, type: "presentationOpenForm", meta });
  }),

  /** DELETE /:id/evaluations/:evaluationId/claim — quem pegou desiste (antes de enviar); o vínculo volta a ser aberto. */
  releaseClaim: asyncHandler(async (req: Request, res: Response) => {
    const data = await releasePresentationClaimService(req.user!.uid, req.params.id, req.params.evaluationId);
    return handleSuccess({ res, message: "Você desistiu deste formulário.", data, type: "presentationEvaluation" });
  }),

  listProjectProgress: asyncHandler(async (req: Request, res: Response) => {
    const { page, limit } = parsePageLimit(req);
    const { items, meta } = await listPresentationProjectProgressService(req.user!.uid, req.params.id, {
      page,
      limit,
      sort: req.query.sort === "least" ? "least" : "order",
    });
    return handleSuccess({ res, data: items, type: "presentationProjectProgress", meta });
  }),

  // `?page&limit&scope` pagina o ranking (padrão, só com nota), todos com o ranking primeiro (`all`) ou todos em ordem
  // alfabética (`projects`); sem page → completo.
  getResults: asyncHandler(async (req: Request, res: Response) => {
    const scope = PRESENTATION_RESULTS_SCOPES.find((value) => value === req.query.scope) ?? "ranking";
    const paging = req.query.page !== undefined ? { ...parsePageLimit(req), scope } : undefined;
    const { results, meta } = await getPresentationResultsService(req.user!.uid, req.params.id, paging);
    return handleSuccess({ res, data: results, type: "presentationResults", meta });
  }),

  exportResults: asyncHandler(async (req: Request, res: Response) => {
    const { buffer, fileName } = await buildPresentationResultsXlsx(req.user!.uid, req.params.id);
    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    res.setHeader("Content-Disposition", `attachment; filename*=UTF-8''${encodeURIComponent(fileName)}`);
    res.send(buffer);
  }),

  createPresentation: asyncHandler(async (req: Request, res: Response) => {
    const uid = req.user!.uid;
    const dto = CreatePresentationDto.parse(req.body);
    const created = await presentationService.createPresentationService(uid, dto);
    return handleSuccess({ res, status: 201, message: "Apresentação criada.", data: created, type: "presentation" });
  }),

  getPresentation: asyncHandler(async (req: Request, res: Response) => {
    const uid = req.user!.uid;
    const { id } = req.params;
    const presentation = await presentationService.getPresentationByIdService(uid, id);
    return handleSuccess({ res, data: presentation, type: "presentation" });
  }),

  listFormUsage: asyncHandler(async (req: Request, res: Response) => {
    const data = await presentationService.listPresentationFormUsageService(req.user!.uid, req.params.formId);
    return handleSuccess({ res, data, type: "presentation" });
  }),

  listMyPresentations: asyncHandler(async (req: Request, res: Response) => {
    const uid = req.user!.uid;
    const { page, limit } = parsePageLimit(req);
    const status = req.query.status as string | undefined;
    const search = typeof req.query.search === "string" ? req.query.search.slice(0, 100) : undefined;
    const result = await presentationService.listPresentationsService({ uid, status, search, page, limit });
    const { items, ...meta } = result;
    return handleSuccess({ res, data: items, meta, type: "presentation" });
  }),

  // GET /presentations/me/home — seção "Apresentações" do Home (ao vivo, ações, próxima, recentes, último resultado)
  getMyHome: asyncHandler(async (req: Request, res: Response) => {
    const data = await getPresentationsHomeService(req.user!.uid);
    return handleSuccess({ res, data, type: "presentation" });
  }),

  listAllPresentations: asyncHandler(async (req: Request, res: Response) => {
    const { page, limit } = parsePageLimit(req);
    const status = req.query.status as string | undefined;
    const result = await presentationService.listAllPresentationsService({ status, page, limit });
    const { items, ...meta } = result;
    return handleSuccess({ res, data: items, meta, type: "presentation" });
  }),

  updatePresentation: asyncHandler(async (req: Request, res: Response) => {
    const uid = req.user!.uid;
    const { id } = req.params;
    const dto = UpdatePresentationDto.parse(req.body);
    const updated = await presentationService.updatePresentationService(uid, id, dto);
    return handleSuccess({ res, message: "Apresentação atualizada.", data: updated, type: "presentation" });
  }),

  startPresentation: asyncHandler(async (req: Request, res: Response) => {
    const uid = req.user!.uid;
    const { id } = req.params;
    const updated = await presentationService.startPresentationService(uid, id);
    return handleSuccess({ res, message: "Apresentação iniciada.", data: updated, type: "presentation" });
  }),

  finishPresentation: asyncHandler(async (req: Request, res: Response) => {
    const uid = req.user!.uid;
    const { id } = req.params;
    const updated = await presentationService.finishPresentationService(uid, id);
    return handleSuccess({ res, message: "Apresentação encerrada.", data: updated, type: "presentation" });
  }),

  cancelPresentation: asyncHandler(async (req: Request, res: Response) => {
    const uid = req.user!.uid;
    const { id } = req.params;
    const updated = await presentationService.cancelPresentationService(uid, id);
    return handleSuccess({ res, message: "Apresentação cancelada.", data: updated, type: "presentation" });
  }),

  presentationTurn: asyncHandler(async (req: Request, res: Response) => {
    const uid = req.user!.uid;
    const { id } = req.params;
    const dto = PresentationTurnDto.parse(req.body);
    const updated = await presentationService.presentationTurnService(uid, id, dto);
    return handleSuccess({ res, message: "Vez atualizada.", data: updated, type: "presentation" });
  }),

  deletePresentation: asyncHandler(async (req: Request, res: Response) => {
    const uid = req.user!.uid;
    const { id } = req.params;
    await presentationService.deletePresentationService(uid, id);
    return handleSuccess({ res, message: "Apresentação removida.", type: "presentation" });
  }),

  addParticipant: asyncHandler(async (req: Request, res: Response) => {
    const uid = req.user!.uid;
    const { id } = req.params;
    const dto = AddParticipantDto.parse(req.body);
    const updated = await presentationService.addParticipantsService(uid, id, dto.userIds);
    const message = dto.userIds.length === 1 ? "Participante adicionado." : "Participantes adicionados.";
    return handleSuccess({ res, status: 201, message, data: updated, type: "presentation" });
  }),

  removeParticipant: asyncHandler(async (req: Request, res: Response) => {
    const uid = req.user!.uid;
    const { id, userId } = req.params;
    const updated = await presentationService.removeParticipantService(uid, id, userId);
    return handleSuccess({ res, message: "Participante removido.", data: updated, type: "presentation" });
  }),

  // Disciplinas próprias da apresentação (mesmos DTOs do evento).
  createDisciplines: asyncHandler(async (req: Request, res: Response) => {
    const { items } = CreateManyDisciplinesDto.parse(req.body);
    const result = await createPresentationDisciplinesService(req.user!.uid, req.params.id, items);
    return handleSuccess({ res, status: 201, data: result, type: "discipline" });
  }),

  updateDiscipline: asyncHandler(async (req: Request, res: Response) => {
    const dto = UpdateDisciplineDto.parse(req.body);
    const updated = await updatePresentationDisciplineService(req.user!.uid, req.params.id, req.params.disciplineId, dto);
    return handleSuccess({ res, message: "Disciplina atualizada", data: updated, type: "discipline" });
  }),

  deleteDiscipline: asyncHandler(async (req: Request, res: Response) => {
    await deletePresentationDisciplineService(req.user!.uid, req.params.id, req.params.disciplineId);
    return handleSuccess({ res, message: "Disciplina removida", data: null, type: "discipline" });
  }),

  /** POST /:id/forms/sync { formIds? } — troca as cópias desatualizadas pela versão atual da biblioteca (rascunho). */
  syncForms: asyncHandler(async (req: Request, res: Response) => {
    const { formIds } = SyncPresentationFormsDto.parse(req.body ?? {});
    const result = await syncPresentationFormsService(req.user!.uid, req.params.id, formIds);
    return handleSuccess({ res, message: "Formulários atualizados", data: result, type: "presentation" });
  }),

  /** POST /:id/forms/link { formId, projectIds? } — vincula um form a vários projetos (ausente = todos). */
  linkForms: asyncHandler(async (req: Request, res: Response) => {
    const { formId, projectIds } = LinkPresentationFormsDto.parse(req.body);
    const result = await linkFormToPresentationProjectsService(req.user!.uid, req.params.id, formId, projectIds);
    return handleSuccess({ res, status: 201, message: "Formulário vinculado", data: result, type: "presentation" });
  }),

  setDisciplineProjects: asyncHandler(async (req: Request, res: Response) => {
    const { projectIds } = SetPresentationDisciplineProjectsDto.parse(req.body);
    const result = await setPresentationDisciplineProjectsService(req.user!.uid, req.params.id, req.params.disciplineId, projectIds);
    return handleSuccess({ res, message: "Projetos da disciplina atualizados", data: result, type: "discipline" });
  }),
};
