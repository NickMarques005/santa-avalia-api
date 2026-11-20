import { Request, Response } from "express";
import { z } from "zod";
import {
  claimPresentationFormService,
  setPresentationFormEvaluatorsService,
} from "../services/presentationFormEvaluators.service";
import { asyncHandler } from "@utils/handlers/async/asyncHandler";
import { handleSuccess } from "@utils/handlers/response/responseHandler";
import { parsePageLimit } from "@utils/helpers/parse/query/parsePagination.helper";
import * as projectService from "../services/presentation-project.service";

import {
  CreatePresentationProjectDto,
  ImportPresentationProjectsDto,
  LinkPresentationProjectFormDto,
  UpdatePresentationProjectDto,
} from "../dtos/presentation-project.dto";

const SetFormEvaluatorsDto = z.object({ evaluatorIds: z.array(z.string()).max(50) });

export const presentationProjectController = {
  /** PUT /:projectId/forms/:formId/evaluators { evaluatorIds } — gestão define quem avalia (vazio = aberto). */
  setFormEvaluators: asyncHandler(async (req: Request, res: Response) => {
    const { presentationId, projectId, formId } = req.params;
    const { evaluatorIds } = SetFormEvaluatorsDto.parse(req.body);
    const data = await setPresentationFormEvaluatorsService(req.user!.uid, presentationId, projectId, formId, evaluatorIds);
    return handleSuccess({ res, message: "Avaliadores atualizados.", data, type: "presentationProject" });
  }),

  /** POST /:projectId/forms/:formId/claim — participante pega um vínculo aberto; devolve a avaliação criada. */
  claimForm: asyncHandler(async (req: Request, res: Response) => {
    const { presentationId, projectId, formId } = req.params;
    const data = await claimPresentationFormService(req.user!.uid, presentationId, projectId, formId);
    return handleSuccess({ res, status: 201, message: "Formulário reservado para você.", data, type: "presentationEvaluation" });
  }),

  createProject: asyncHandler(async (req: Request, res: Response) => {
    const uid = req.user!.uid;
    const { presentationId } = req.params;
    const dto = CreatePresentationProjectDto.parse(req.body);
    const created = await projectService.createPresentationProjectService(uid, presentationId, dto);
    return handleSuccess({ res, status: 201, message: "Projeto criado.", data: created, type: "presentationProject" });
  }),

  /** POST /batch — importação CSV; devolve criados/ignorados por índice da linha enviada. */
  importProjects: asyncHandler(async (req: Request, res: Response) => {
    const { items } = ImportPresentationProjectsDto.parse(req.body);
    const data = await projectService.importPresentationProjectsService(req.user!.uid, req.params.presentationId, items);
    return handleSuccess({ res, status: 201, data, type: "presentationProject" });
  }),

  getProject: asyncHandler(async (req: Request, res: Response) => {
    const uid = req.user!.uid;
    const { presentationId, projectId } = req.params;
    const project = await projectService.getPresentationProjectByIdService(uid, presentationId, projectId);
    return handleSuccess({ res, data: project, type: "presentationProject" });
  }),

  listProjects: asyncHandler(async (req: Request, res: Response) => {
    const uid = req.user!.uid;
    const { presentationId } = req.params;
    const { page, limit } = parsePageLimit(req);
    const result = await projectService.listPresentationProjectsService(uid, presentationId, { page, limit });
    const { items, ...meta } = result;
    return handleSuccess({ res, data: items, meta, type: "presentationProject" });
  }),

  updateProject: asyncHandler(async (req: Request, res: Response) => {
    const uid = req.user!.uid;
    const { presentationId, projectId } = req.params;
    const dto = UpdatePresentationProjectDto.parse(req.body);
    const updated = await projectService.updatePresentationProjectService(uid, presentationId, projectId, dto);
    return handleSuccess({ res, message: "Projeto atualizado.", data: updated, type: "presentationProject" });
  }),

  deleteProject: asyncHandler(async (req: Request, res: Response) => {
    const uid = req.user!.uid;
    const { presentationId, projectId } = req.params;
    await projectService.deletePresentationProjectService(uid, presentationId, projectId);
    return handleSuccess({ res, message: "Projeto removido.", type: "presentationProject" });
  }),

  linkForm: asyncHandler(async (req: Request, res: Response) => {
    const uid = req.user!.uid;
    const { presentationId, projectId } = req.params;
    const { formId } = LinkPresentationProjectFormDto.parse(req.body);
    const updated = await projectService.linkFormToPresentationProjectService(uid, presentationId, projectId, formId);
    return handleSuccess({ res, status: 201, message: "Formulário vinculado.", data: updated, type: "presentationProject" });
  }),

  unlinkForm: asyncHandler(async (req: Request, res: Response) => {
    const uid = req.user!.uid;
    const { presentationId, projectId, formId } = req.params;
    const updated = await projectService.unlinkFormFromPresentationProjectService(uid, presentationId, projectId, formId);
    return handleSuccess({ res, message: "Formulário desvinculado.", data: updated, type: "presentationProject" });
  }),
};
