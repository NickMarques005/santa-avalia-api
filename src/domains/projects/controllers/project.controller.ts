import { Request, Response } from "express";
import { asyncHandler } from "@utils/handlers/async/asyncHandler";
import {
  handleSuccess,
  handleError,
} from "@utils/handlers/response/responseHandler";
import { ProjectService } from "../services/project.service";

/**
 * Project controller — usa padrão handleSuccess/handleError
 */

export const projectController = {
  createProject: asyncHandler(async (req: Request, res: Response) => {
    const createdBy = req.user?.uid || null;
    const { eventId } = req.params;
    const payload = { ...req.body, eventId, createdBy };
    const created = await ProjectService.createProjectService(payload);
    return handleSuccess({
      res,
      status: 201,
      message: "Projeto criado",
      data: created,
      type: "project",
    });
  }),

  getAllProjects: asyncHandler(async (req: Request, res: Response) => {
    const eventId = (req.query.eventId as string) || undefined;
    const page = Math.max(1, parseInt((req.query.page as string) || "1", 10));
    const limit = Math.min(
      100,
      Math.max(1, parseInt((req.query.limit as string) || "10", 10))
    );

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
  }),

  getProjectById: asyncHandler(async (req: Request, res: Response) => {
    const projectId = req.params.projectId;
    const item = await ProjectService.getProjectByIdService(projectId);
    return handleSuccess({
      res,
      message: "Projeto encontrado",
      data: item,
      type: "project",
    });
  }),

  updateProject: asyncHandler(async (req: Request, res: Response) => {
    const projectId = req.params.projectId;
    const updatedBy = req.user?.uid || null;
    const updates = req.body;
    const updated = await ProjectService.updateProjectService(
      projectId,
      updates,
      updatedBy
    );
    return handleSuccess({
      res,
      message: "Projeto atualizado",
      data: updated,
      type: "project",
    });
  }),

  publishProject: asyncHandler(async (req: Request, res: Response) => {
    const projectId = req.params.projectId;
    const updatedBy = req.user?.uid || null;
    const published = await ProjectService.publishProjectService(
      projectId,
      updatedBy
    );
    return handleSuccess({
      res,
      message: "Projeto publicado",
      data: published,
      type: "project",
    });
  }),

  archiveProject: asyncHandler(async (req: Request, res: Response) => {
    const projectId = req.params.projectId;
    const archivedBy = req.user?.uid || null;
    const archived = await ProjectService.archiveProjectService(
      projectId,
      archivedBy
    );
    return handleSuccess({
      res,
      message: "Projeto arquivado",
      data: archived,
      type: "project",
    });
  }),

  deleteProject: asyncHandler(async (req: Request, res: Response) => {
    const projectId = req.params.projectId;
    const hard = req.query.hard === "true";
    const deletedBy = (req as any).user?.uid || null;
    const deleted = await ProjectService.deleteProjectService(
      projectId,
      deletedBy,
      hard
    );
    return handleSuccess({ res, message: "Projeto removido", data: deleted });
  }),

  linkDiscipline: asyncHandler(async (req: Request, res: Response) => {
    const projectId = req.params.projectId;
    const disciplineId = req.params.disciplineId;
    const updated = await ProjectService.linkDisciplineService(
      projectId,
      disciplineId
    );
    return handleSuccess({
      res,
      message: "Disciplina vinculada ao projeto",
      data: updated,
      type: "project",
    });
  }),
};
