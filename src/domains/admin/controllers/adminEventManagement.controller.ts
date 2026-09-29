import { Request, Response } from "express";
import { asyncHandler } from "@utils/handlers/async/asyncHandler";
import {
  handleError,
  handleSuccess,
} from "@utils/handlers/response/responseHandler";
import { adminEventManagementService } from "../services/adminEventManagement.service";
import {
  BulkEventIdsSchema,
  ListAdminEventsQuerySchema,
} from "../dtos/request/adminEventManagement.dto";

export const adminEventManagementController = {
  listEvents: asyncHandler(async (req: Request, res: Response) => {
    const query = ListAdminEventsQuerySchema.parse(req.query);

    try {
      const result = await adminEventManagementService.listEvents(query);

      return handleSuccess({
        res,
        message: "Eventos listados com sucesso.",
        data: result.events,
        meta: result.meta,
        type: "events",
      });
    } catch (error: any) {
      return handleError({
        res,
        status: error.statusCode ?? 500,
        error: error.message ?? "Erro ao listar eventos.",
      });
    }
  }),

  getEventManagementStats: asyncHandler(async (_req: Request, res: Response) => {
    try {
      const stats = await adminEventManagementService.getEventManagementStats();
      return handleSuccess({
        res,
        message: "Estatísticas de eventos.",
        data: stats,
      });
    } catch (error: any) {
      return handleError({
        res,
        status: error.statusCode ?? 500,
        error: error.message ?? "Erro ao buscar estatísticas de eventos.",
      });
    }
  }),

  archiveEvent: asyncHandler(async (req: Request, res: Response) => {
    const { id } = req.params;

    try {
      const event = await adminEventManagementService.archiveEvent(id, req.user!.uid);
      return handleSuccess({
        res,
        message: "Evento arquivado com sucesso.",
        data: event,
        type: "event",
      });
    } catch (error: any) {
      return handleError({
        res,
        status: error.statusCode ?? 500,
        error: error.message ?? "Erro ao arquivar evento.",
      });
    }
  }),

  unarchiveEvent: asyncHandler(async (req: Request, res: Response) => {
    const { id } = req.params;

    try {
      const event = await adminEventManagementService.unarchiveEvent(id);
      return handleSuccess({
        res,
        message: "Evento desarquivado com sucesso.",
        data: event,
        type: "event",
      });
    } catch (error: any) {
      return handleError({
        res,
        status: error.statusCode ?? 500,
        error: error.message ?? "Erro ao desarquivar evento.",
      });
    }
  }),

  archiveManyEvents: asyncHandler(async (req: Request, res: Response) => {
    const { ids } = BulkEventIdsSchema.parse(req.body);

    try {
      const result = await adminEventManagementService.archiveManyEvents(ids, req.user!.uid);
      return handleSuccess({
        res,
        message: `${result.archivedCount} evento(s) arquivado(s).`,
        data: result,
      });
    } catch (error: any) {
      return handleError({
        res,
        status: error.statusCode ?? 500,
        error: error.message ?? "Erro ao arquivar eventos.",
      });
    }
  }),

  unarchiveManyEvents: asyncHandler(async (req: Request, res: Response) => {
    const { ids } = BulkEventIdsSchema.parse(req.body);

    try {
      const result = await adminEventManagementService.unarchiveManyEvents(ids);
      return handleSuccess({
        res,
        message: `${result.unarchivedCount} evento(s) desarquivado(s).`,
        data: result,
      });
    } catch (error: any) {
      return handleError({
        res,
        status: error.statusCode ?? 500,
        error: error.message ?? "Erro ao desarquivar eventos.",
      });
    }
  }),

  removeEventToTrash: asyncHandler(async (req: Request, res: Response) => {
    const { id } = req.params;

    try {
      await adminEventManagementService.removeEventToTrash(id, req.user!.uid);
      return handleSuccess({
        res,
        message: "Evento movido para a lixeira com sucesso.",
        data: null,
        type: "event",
      });
    } catch (error: any) {
      return handleError({
        res,
        status: error.statusCode ?? 500,
        error: error.message ?? "Erro ao remover evento.",
      });
    }
  }),

  removeManyEventsToTrash: asyncHandler(async (req: Request, res: Response) => {
    const { ids } = BulkEventIdsSchema.parse(req.body);

    try {
      const result = await adminEventManagementService.removeManyEventsToTrash(ids, req.user!.uid);
      return handleSuccess({
        res,
        message: `${result.movedCount} evento(s) movido(s) para a lixeira.`,
        data: result,
      });
    } catch (error: any) {
      return handleError({
        res,
        status: error.statusCode ?? 500,
        error: error.message ?? "Erro ao mover eventos para a lixeira.",
      });
    }
  }),
};
