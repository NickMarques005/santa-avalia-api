import { Request, Response } from "express";
import { asyncHandler } from "@utils/handlers/async/asyncHandler";
import {
  handleError,
  handleSuccess,
} from "@utils/handlers/response/responseHandler";
import { DisciplineService } from "../services/discipline.services";
import {
  CreateDisciplineDto,
  UpdateDisciplineDto,
} from "../dtos/discipline.dto";
import { parsePageLimit } from "@utils/helpers/parse/query/parsePagination.helper";

export const disciplineController = {
  createDiscipline: asyncHandler(async (req: Request, res: Response) => {
    try {
      const eventId = req.params.eventId;
      const uid = req.user!.uid;
      const dto = CreateDisciplineDto.parse(req.body);
      const created = await DisciplineService.createDisciplineService({
        ...dto,
        eventId,
        createdBy: uid,
      });
      return handleSuccess({
        res,
        status: 201,
        message: "Disciplina criada com sucesso",
        data: created,
        type: "discipline",
      });
    } catch (err: any) {
      return handleError({
        res,
        status: err.statusCode || 500,
        error: err.message || "Erro ao criar disciplina",
      });
    }
  }),

  updateDiscipline: asyncHandler(async (req: Request, res: Response) => {
    try {
      const { id } = req.params;
      const uid = req.user!.uid;
      const dto = UpdateDisciplineDto.parse(req.body);
      const updated = await DisciplineService.updateDisciplineService(
        id,
        dto,
        uid,
      );
      return handleSuccess({
        res,
        message: "Disciplina atualizada",
        data: updated,
        type: "discipline",
      });
    } catch (err: any) {
      return handleError({
        res,
        status: err.statusCode || 500,
        error: err.message || "Erro ao atualizar disciplina",
      });
    }
  }),

  deleteDiscipline: asyncHandler(async (req: Request, res: Response) => {
    try {
      const { id } = req.params;
      const uid = req.user!.uid;
      const hard = req.query.hard === "true";
      await DisciplineService.deleteDisciplineService(id, uid, hard);
      return handleSuccess({ res, message: "Disciplina removida" });
    } catch (err: any) {
      return handleError({
        res,
        status: err.statusCode || 500,
        error: err.message || "Erro ao remover disciplina",
      });
    }
  }),

  getAllDisciplines: asyncHandler(async (req: Request, res: Response) => {
    try {
      const { page, limit } = parsePageLimit(req);
      const search = (req.query.search as string) || "";
      // Prioriza o eventId do param de rota (contexto de sub-rota de evento)
      const eventId =
        req.params.eventId || (req.query.eventId as string) || null;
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
        meta: {
          page: result.page,
          limit: result.limit,
          total: result.total,
          totalPages: result.totalPages,
        },
        type: "discipline",
      });
    } catch (err: any) {
      return handleError({
        res,
        status: err.statusCode || 500,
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
      return handleError({
        res,
        status: err.statusCode || 500,
        error: err.message || "Erro ao buscar disciplina",
      });
    }
  }),
};
