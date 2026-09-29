import { Request, Response } from "express";
import { asyncHandler } from "@utils/handlers/async/asyncHandler";
import {
  handleError,
  handleSuccess,
} from "@utils/handlers/response/responseHandler";
import { adminEventBinService } from "../services/adminEventBin.service";
import {
  BulkEventIdsSchema,
  ListBinEventsQuerySchema,
} from "../dtos/request/adminEventBin.dto";

export const adminEventBinController = {
  listBinEvents: asyncHandler(async (req: Request, res: Response) => {
    const query = ListBinEventsQuerySchema.parse(req.query);

    try {
      const result = await adminEventBinService.listBinEvents(query);

      return handleSuccess({
        res,
        message: "Lixeira listada com sucesso.",
        data: result.events,
        meta: result.meta,
        type: "events",
      });
    } catch (error: any) {
      return handleError({
        res,
        status: error.statusCode ?? 500,
        error: error.message ?? "Erro ao listar lixeira.",
      });
    }
  }),

  restoreEvent: asyncHandler(async (req: Request, res: Response) => {
    const { id } = req.params;

    try {
      const event = await adminEventBinService.restoreEvent(id);
      return handleSuccess({
        res,
        message: "Evento restaurado com sucesso.",
        data: event,
        type: "event",
      });
    } catch (error: any) {
      return handleError({
        res,
        status: error.statusCode ?? 500,
        error: error.message ?? "Erro ao restaurar evento.",
      });
    }
  }),

  restoreManyEvents: asyncHandler(async (req: Request, res: Response) => {
    const { ids } = BulkEventIdsSchema.parse(req.body);

    try {
      const result = await adminEventBinService.restoreManyEvents(ids);
      return handleSuccess({
        res,
        message: `${result.restoredCount} evento(s) restaurado(s) com sucesso.`,
        data: result,
      });
    } catch (error: any) {
      return handleError({
        res,
        status: error.statusCode ?? 500,
        error: error.message ?? "Erro ao restaurar eventos.",
      });
    }
  }),

  restoreAllEvents: asyncHandler(async (_req: Request, res: Response) => {
    try {
      const result = await adminEventBinService.restoreAllEvents();
      return handleSuccess({
        res,
        message: `${result.restoredCount} evento(s) restaurado(s) com sucesso.`,
        data: result,
      });
    } catch (error: any) {
      return handleError({
        res,
        status: error.statusCode ?? 500,
        error: error.message ?? "Erro ao restaurar todos os eventos.",
      });
    }
  }),

  permanentDeleteEvent: asyncHandler(async (req: Request, res: Response) => {
    const { id } = req.params;

    try {
      await adminEventBinService.permanentDeleteEvent(id);
      return handleSuccess({
        res,
        message: "Evento excluído permanentemente.",
        data: null,
        type: "event",
      });
    } catch (error: any) {
      return handleError({
        res,
        status: error.statusCode ?? 500,
        error: error.message ?? "Erro ao excluir evento permanentemente.",
      });
    }
  }),

  permanentDeleteManyEvents: asyncHandler(async (req: Request, res: Response) => {
    const { ids } = BulkEventIdsSchema.parse(req.body);

    try {
      const result = await adminEventBinService.permanentDeleteManyEvents(ids);
      return handleSuccess({
        res,
        message: `${result.deletedCount} evento(s) excluído(s) permanentemente.`,
        data: result,
      });
    } catch (error: any) {
      return handleError({
        res,
        status: error.statusCode ?? 500,
        error: error.message ?? "Erro ao excluir eventos permanentemente.",
      });
    }
  }),

  emptyBin: asyncHandler(async (_req: Request, res: Response) => {
    try {
      const result = await adminEventBinService.emptyBin();
      return handleSuccess({
        res,
        message: `Lixeira esvaziada. ${result.deletedCount} evento(s) removido(s).`,
        data: result,
      });
    } catch (error: any) {
      return handleError({
        res,
        status: error.statusCode ?? 500,
        error: error.message ?? "Erro ao esvaziar lixeira.",
      });
    }
  }),
};
