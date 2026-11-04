import { Request, Response } from "express";
import { asyncHandler } from "@utils/handlers/async/asyncHandler";
import { handleSuccess } from "@utils/handlers/response/responseHandler";
import { adminEventManagementService } from "../services/adminEventManagement.service";
import {
  BulkEventIdsSchema,
  ListAdminEventsQuerySchema,
} from "../dtos/request/adminEventManagement.dto";

export const adminEventManagementController = {
  listEvents: asyncHandler(async (req: Request, res: Response) => {
    const query = ListAdminEventsQuerySchema.parse(req.query);

    const result = await adminEventManagementService.listEvents(query);

    return handleSuccess({
      res,
      message: "Eventos listados com sucesso.",
      data: result.events,
      meta: result.meta,
      type: "events",
    });
  }),

  getEventManagementStats: asyncHandler(async (_req: Request, res: Response) => {
    const stats = await adminEventManagementService.getEventManagementStats();
    return handleSuccess({
      res,
      message: "Estatísticas de eventos.",
      data: stats,
    });
  }),

  archiveEvent: asyncHandler(async (req: Request, res: Response) => {
    const { id } = req.params;

    const event = await adminEventManagementService.archiveEvent(id, req.user!.uid);
    return handleSuccess({
      res,
      message: "Evento arquivado com sucesso.",
      data: event,
      type: "event",
    });
  }),

  unarchiveEvent: asyncHandler(async (req: Request, res: Response) => {
    const { id } = req.params;

    const event = await adminEventManagementService.unarchiveEvent(id);
    return handleSuccess({
      res,
      message: "Evento desarquivado com sucesso.",
      data: event,
      type: "event",
    });
  }),

  archiveManyEvents: asyncHandler(async (req: Request, res: Response) => {
    const { ids } = BulkEventIdsSchema.parse(req.body);

    const result = await adminEventManagementService.archiveManyEvents(ids, req.user!.uid);
    return handleSuccess({
      res,
      message: `${result.archivedCount} evento(s) arquivado(s).`,
      data: result,
    });
  }),

  unarchiveManyEvents: asyncHandler(async (req: Request, res: Response) => {
    const { ids } = BulkEventIdsSchema.parse(req.body);

    const result = await adminEventManagementService.unarchiveManyEvents(ids);
    return handleSuccess({
      res,
      message: `${result.unarchivedCount} evento(s) desarquivado(s).`,
      data: result,
    });
  }),

  removeEventToTrash: asyncHandler(async (req: Request, res: Response) => {
    const { id } = req.params;

    await adminEventManagementService.removeEventToTrash(id, req.user!.uid);
    return handleSuccess({
      res,
      message: "Evento movido para a lixeira com sucesso.",
      data: null,
      type: "event",
    });
  }),

  removeManyEventsToTrash: asyncHandler(async (req: Request, res: Response) => {
    const { ids } = BulkEventIdsSchema.parse(req.body);

    const result = await adminEventManagementService.removeManyEventsToTrash(ids, req.user!.uid);
    return handleSuccess({
      res,
      message: `${result.movedCount} evento(s) movido(s) para a lixeira.`,
      data: result,
    });
  }),
};
