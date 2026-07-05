import { Request, Response } from "express";
import { asyncHandler } from "@utils/handlers/async/asyncHandler";
import {
  handleSuccess,
  handleError,
} from "@utils/handlers/response/responseHandler";
import { ProjectService } from "../services/project.service";
import { CreateProjectDto, UpdateProjectDto } from "../dtos/project.dto";
import { parsePageLimit } from "@utils/helpers/parse/query/parsePagination.helper";

export const projectController = {
  createProject: asyncHandler(async (req: Request, res: Response) => {
    try {
      const eventId = req.params.eventId;
      const uid = req.user!.uid;
      const dto = CreateProjectDto.parse(req.body);
      const created = await ProjectService.createProjectService({
        ...dto,
        eventId,
        createdBy: uid,
      });
      return handleSuccess({
        res,
        status: 201,
        message: "Projeto criado",
        data: created,
        type: "project",
      });
    } catch (err: any) {
      return handleError({
        res,
        status: err.statusCode || 500,
        error: err.message || "Erro ao criar projeto",
      });
    }
  }),

  getAllProjects: asyncHandler(async (req: Request, res: Response) => {
    try {
      const { page, limit } = parsePageLimit(req);
      const eventId =
        req.params.eventId || (req.query.eventId as string) || null;
      const result = await ProjectService.listProjectsService({
        eventId,
        page,
        limit,
      });
      return handleSuccess({
        res,
        message: "Projetos listados",
        data: result.items,
        meta: {
          page: result.page,
          limit: result.limit,
          total: result.total,
          totalPages: result.totalPages,
        },
        type: "projects",
      });
    } catch (err: any) {
      return handleError({
        res,
        status: err.statusCode || 500,
        error: err.message || "Erro ao listar projetos",
      });
    }
  }),

  getProjectById: asyncHandler(async (req: Request, res: Response) => {
    try {
      const item = await ProjectService.getProjectByIdService(
        req.params.projectId,
      );
      return handleSuccess({
        res,
        message: "Projeto encontrado",
        data: item,
        type: "project",
      });
    } catch (err: any) {
      return handleError({
        res,
        status: err.statusCode || 500,
        error: err.message || "Erro ao buscar projeto",
      });
    }
  }),

  updateProject: asyncHandler(async (req: Request, res: Response) => {
    try {
      const uid = req.user!.uid;
      const dto = UpdateProjectDto.parse(req.body);
      const updated = await ProjectService.updateProjectService(
        req.params.projectId,
        dto,
        uid,
      );
      return handleSuccess({
        res,
        message: "Projeto atualizado",
        data: updated,
        type: "project",
      });
    } catch (err: any) {
      return handleError({
        res,
        status: err.statusCode || 500,
        error: err.message || "Erro ao atualizar projeto",
      });
    }
  }),

  publishProject: asyncHandler(async (req: Request, res: Response) => {
    try {
      const uid = req.user!.uid;
      const published = await ProjectService.publishProjectService(
        req.params.projectId,
        uid,
      );
      return handleSuccess({
        res,
        message: "Projeto submetido",
        data: published,
        type: "project",
      });
    } catch (err: any) {
      return handleError({
        res,
        status: err.statusCode || 500,
        error: err.message || "Erro ao submeter projeto",
      });
    }
  }),

  archiveProject: asyncHandler(async (req: Request, res: Response) => {
    try {
      const uid = req.user!.uid;
      const archived = await ProjectService.archiveProjectService(
        req.params.projectId,
        uid,
      );
      return handleSuccess({
        res,
        message: "Projeto arquivado",
        data: archived,
        type: "project",
      });
    } catch (err: any) {
      return handleError({
        res,
        status: err.statusCode || 500,
        error: err.message || "Erro ao arquivar projeto",
      });
    }
  }),

  unarchiveProject: asyncHandler(async (req: Request, res: Response) => {
    try {
      const uid = req.user!.uid;
      const unarchived = await ProjectService.unarchiveProjectService(
        req.params.projectId,
        uid,
      );
      return handleSuccess({
        res,
        message: "Projeto desarquivado",
        data: unarchived,
        type: "project",
      });
    } catch (err: any) {
      return handleError({
        res,
        status: err.statusCode || 500,
        error: err.message || "Erro ao desarquivar projeto",
      });
    }
  }),

  deleteProject: asyncHandler(async (req: Request, res: Response) => {
    try {
      const uid = req.user!.uid;
      const hard = req.query.hard === "true";
      await ProjectService.deleteProjectService(
        req.params.projectId,
        uid,
        hard,
      );
      return handleSuccess({ res, message: "Projeto removido" });
    } catch (err: any) {
      return handleError({
        res,
        status: err.statusCode || 500,
        error: err.message || "Erro ao remover projeto",
      });
    }
  }),

  linkDiscipline: asyncHandler(async (req: Request, res: Response) => {
    try {
      const updated = await ProjectService.linkDisciplineService(
        req.params.projectId,
        req.params.disciplineId,
      );
      return handleSuccess({
        res,
        message: "Disciplina vinculada ao projeto",
        data: updated,
        type: "project",
      });
    } catch (err: any) {
      return handleError({
        res,
        status: err.statusCode || 500,
        error: err.message || "Erro ao vincular disciplina",
      });
    }
  }),
};
