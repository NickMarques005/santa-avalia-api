import { Request, Response } from "express";
import { asyncHandler } from "@utils/handlers/async/asyncHandler";
import { handleSuccess, handleError } from "@utils/handlers/response/responseHandler";
import { parsePageLimit } from "@utils/helpers/parse/query/parsePagination.helper";
import * as projectService from "../services/presentation-project.service";
import {
  CreatePresentationProjectDto,
  UpdatePresentationProjectDto,
} from "../dtos/presentation-project.dto";

export const presentationProjectController = {
  createProject: asyncHandler(async (req: Request, res: Response) => {
    try {
      const uid = req.user!.uid;
      const { presentationId } = req.params;
      const dto = CreatePresentationProjectDto.parse(req.body);
      const created = await projectService.createPresentationProjectService(uid, presentationId, dto);
      return handleSuccess({ res, status: 201, message: "Projeto criado.", data: created, type: "presentationProject" });
    } catch (error: any) {
      return handleError({ res, status: error.statusCode || 500, error: error.message });
    }
  }),

  getProject: asyncHandler(async (req: Request, res: Response) => {
    try {
      const uid = req.user!.uid;
      const { presentationId, projectId } = req.params;
      const project = await projectService.getPresentationProjectByIdService(uid, presentationId, projectId);
      return handleSuccess({ res, data: project, type: "presentationProject" });
    } catch (error: any) {
      return handleError({ res, status: error.statusCode || 500, error: error.message });
    }
  }),

  listProjects: asyncHandler(async (req: Request, res: Response) => {
    try {
      const uid = req.user!.uid;
      const { presentationId } = req.params;
      const { page, limit } = parsePageLimit(req);
      const result = await projectService.listPresentationProjectsService(uid, presentationId, { page, limit });
      const { items, ...meta } = result;
      return handleSuccess({ res, data: items, meta, type: "presentationProject" });
    } catch (error: any) {
      return handleError({ res, status: error.statusCode || 500, error: error.message });
    }
  }),

  updateProject: asyncHandler(async (req: Request, res: Response) => {
    try {
      const uid = req.user!.uid;
      const { presentationId, projectId } = req.params;
      const dto = UpdatePresentationProjectDto.parse(req.body);
      const updated = await projectService.updatePresentationProjectService(uid, presentationId, projectId, dto);
      return handleSuccess({ res, message: "Projeto atualizado.", data: updated, type: "presentationProject" });
    } catch (error: any) {
      return handleError({ res, status: error.statusCode || 500, error: error.message });
    }
  }),

  deleteProject: asyncHandler(async (req: Request, res: Response) => {
    try {
      const uid = req.user!.uid;
      const { presentationId, projectId } = req.params;
      await projectService.deletePresentationProjectService(uid, presentationId, projectId);
      return handleSuccess({ res, message: "Projeto removido.", type: "presentationProject" });
    } catch (error: any) {
      return handleError({ res, status: error.statusCode || 500, error: error.message });
    }
  }),
};
