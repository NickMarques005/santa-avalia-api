import { Request, Response } from "express";
import { asyncHandler } from "@utils/handlers/async/asyncHandler";
import {
  handleError,
  handleSuccess,
} from "@utils/handlers/response/responseHandler";
import { DisciplineService } from "../services/discipline.services";

export const disciplineController = {
  createDiscipline: asyncHandler(async (req: Request, res: Response) => {
    try {
      const { name, description, templateId, isTemplate } = req.body;
      const { eventId } = req.params;
      const createdBy = (req as any).user?.uid || null;
      const created = await DisciplineService.createDisciplineService({
        name,
        description,
        eventId,
        templateId,
        createdBy,
        isTemplate,
      });

      return handleSuccess({
        res,
        status: 201,
        message: "Disciplina criada com sucesso",
        data: created,
        type: "discipline",
      });
    } catch (err: any) {
      const status = err.statusCode || 500;
      return handleError({
        res,
        status,
        error: err.message || "Erro ao criar disciplina",
      });
    }
  }),

  updateDiscipline: asyncHandler(async (req: Request, res: Response) => {
    try {
      const { id } = req.params;
      const updates = req.body;
      const updatedBy = (req as any).user?.uid || null;
      const updated = await DisciplineService.updateDisciplineService(
        id,
        updates,
        updatedBy
      );

      return handleSuccess({
        res,
        message: "Disciplina atualizada",
        data: updated,
        type: "discipline",
      });
    } catch (err: any) {
      const status = err.statusCode || 500;
      return handleError({
        res,
        status,
        error: err.message || "Erro ao atualizar disciplina",
      });
    }
  }),

  deleteDiscipline: asyncHandler(async (req: Request, res: Response) => {
    try {
      const { id } = req.params;
      const hard = req.query.hard === "true";
      const deletedBy = (req as any).user?.uid || null;
      await DisciplineService.deleteDisciplineService(id, deletedBy, hard);

      return handleSuccess({
        res,
        message: "Disciplina removida",
      });
    } catch (err: any) {
      const status = err.statusCode || 500;
      return handleError({
        res,
        status,
        error: err.message || "Erro ao deletar disciplina",
      });
    }
  }),

  getAllDisciplines: asyncHandler(async (req: Request, res: Response) => {
    try {
      const page = Math.max(1, parseInt((req.query.page as string) || "1", 10));
      const limit = Math.min(
        100,
        Math.max(1, parseInt((req.query.limit as string) || "10", 10))
      );
      const search = (req.query.search as string) || "";
      const eventId = (req.query.eventId as string) || null;

      const result = await DisciplineService.listDisciplinesService({
        search,
        eventId,
        page,
        limit,
      });

      return handleSuccess({
        res,
        message: "Disciplinas listadas",
        data: result.items,
        meta: { page: result.page, limit: result.limit, total: result.total },
        type: "discipline",
      });
    } catch (err: any) {
      const status = err.statusCode || 500;
      return handleError({
        res,
        status,
        error: err.message || "Erro ao listar disciplinas",
      });
    }
  }),

  getDisciplineById: asyncHandler(async (req: Request, res: Response) => {
    try {
      const { id } = req.params;
      const item = await DisciplineService.getDisciplineByIdService(id);

      return handleSuccess({
        res,
        message: "Disciplina encontrada",
        data: item,
        type: "discipline",
      });
    } catch (err: any) {
      const status = err.statusCode || 500;
      return handleError({
        res,
        status,
        error: err.message || "Erro ao buscar disciplina",
      });
    }
  }),
};
