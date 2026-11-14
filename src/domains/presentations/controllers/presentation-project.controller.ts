import { Request, Response } from "express";
import { asyncHandler } from "@utils/handlers/async/asyncHandler";
import { handleSuccess } from "@utils/handlers/response/responseHandler";
import { parsePageLimit } from "@utils/helpers/parse/query/parsePagination.helper";
import * as projectService from "../services/presentation-project.service";
import { controlPresentationTimerService } from "../services/presentationTimer.service";
import { z } from "zod";

const PresentationTimerDto = z.object({ action: z.enum(["start", "pause", "reset"]) });
import {
  CreatePresentationProjectDto,
  LinkPresentationProjectFormDto,
  UpdatePresentationProjectDto,
} from "../dtos/presentation-project.dto";

export const presentationProjectController = {
  createProject: asyncHandler(async (req: Request, res: Response) => {
    const uid = req.user!.uid;
    const { presentationId } = req.params;
    const dto = CreatePresentationProjectDto.parse(req.body);
    const created = await projectService.createPresentationProjectService(uid, presentationId, dto);
    return handleSuccess({ res, status: 201, message: "Projeto criado.", data: created, type: "presentationProject" });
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

  /** PATCH /:projectId/timer { action: "start" | "pause" | "reset" } — cronômetro do projeto. */
  controlTimer: asyncHandler(async (req: Request, res: Response) => {
    const uid = req.user!.uid;
    const { presentationId, projectId } = req.params;
    const { action } = PresentationTimerDto.parse(req.body);
    const timer = await controlPresentationTimerService(uid, presentationId, projectId, action);
    return handleSuccess({ res, message: "Cronômetro atualizado.", data: { projectId, timer }, type: "presentationProject" });
  }),

  unlinkForm: asyncHandler(async (req: Request, res: Response) => {
    const uid = req.user!.uid;
    const { presentationId, projectId, formId } = req.params;
    const updated = await projectService.unlinkFormFromPresentationProjectService(uid, presentationId, projectId, formId);
    return handleSuccess({ res, message: "Formulário desvinculado.", data: updated, type: "presentationProject" });
  }),
};
