import { Request, Response } from "express";
import { asyncHandler } from "@utils/handlers/async/asyncHandler";
import { handleSuccess } from "@utils/handlers/response/responseHandler";
import { adminEventBinService } from "../services/adminEventBin.service";
import {
  BulkEventIdsSchema,
  ListBinEventsQuerySchema,
} from "../dtos/request/adminEventBin.dto";

export const adminEventBinController = {
  listBinEvents: asyncHandler(async (req: Request, res: Response) => {
    const query = ListBinEventsQuerySchema.parse(req.query);

    const result = await adminEventBinService.listBinEvents(query);

    return handleSuccess({
      res,
      message: "Lixeira listada com sucesso.",
      data: result.events,
      meta: result.meta,
      type: "events",
    });
  }),

  restoreEvent: asyncHandler(async (req: Request, res: Response) => {
    const { id } = req.params;

    const event = await adminEventBinService.restoreEvent(id);
    return handleSuccess({
      res,
      message: "Evento restaurado com sucesso.",
      data: event,
      type: "event",
    });
  }),

  restoreManyEvents: asyncHandler(async (req: Request, res: Response) => {
    const { ids } = BulkEventIdsSchema.parse(req.body);

    const result = await adminEventBinService.restoreManyEvents(ids);
    return handleSuccess({
      res,
      message: `${result.restoredCount} evento(s) restaurado(s) com sucesso.`,
      data: result,
    });
  }),

  restoreAllEvents: asyncHandler(async (_req: Request, res: Response) => {
    const result = await adminEventBinService.restoreAllEvents();
    return handleSuccess({
      res,
      message: `${result.restoredCount} evento(s) restaurado(s) com sucesso.`,
      data: result,
    });
  }),

  permanentDeleteEvent: asyncHandler(async (req: Request, res: Response) => {
    const { id } = req.params;

    await adminEventBinService.permanentDeleteEvent(id);
    return handleSuccess({
      res,
      message: "Evento excluído permanentemente.",
      data: null,
      type: "event",
    });
  }),

  permanentDeleteManyEvents: asyncHandler(async (req: Request, res: Response) => {
    const { ids } = BulkEventIdsSchema.parse(req.body);

    const result = await adminEventBinService.permanentDeleteManyEvents(ids);
    return handleSuccess({
      res,
      message: `${result.deletedCount} evento(s) excluído(s) permanentemente.`,
      data: result,
    });
  }),

  emptyBin: asyncHandler(async (_req: Request, res: Response) => {
    const result = await adminEventBinService.emptyBin();
    return handleSuccess({
      res,
      message: `Lixeira esvaziada. ${result.deletedCount} evento(s) removido(s).`,
      data: result,
    });
  }),
};
