import { Request, Response } from "express";
import { asyncHandler } from "@utils/handlers/async/asyncHandler";
import { handleSuccess } from "@utils/handlers/response/responseHandler";
import * as savedEventService from "../services/savedEvent.service";
import { parsePageLimit } from "@utils/helpers/parse/query/parsePagination.helper";

export const savedEventController = {
  saveEvent: asyncHandler(async (req: Request, res: Response) => {
    await savedEventService.saveEvent(req.params.id, req.user!.uid);
    return handleSuccess({ res, message: "Evento salvo", data: null, type: "event" });
  }),

  unsaveEvent: asyncHandler(async (req: Request, res: Response) => {
    await savedEventService.unsaveEvent(req.params.id, req.user!.uid);
    return handleSuccess({ res, message: "Evento removido dos salvos", data: null, type: "event" });
  }),

  listSavedEvents: asyncHandler(async (req: Request, res: Response) => {
    const { page, limit } = parsePageLimit(req);
    const result = await savedEventService.listSavedEvents(req.user!.uid, page, limit);
    return handleSuccess({
      res,
      message: "Eventos salvos",
      data: result.events,
      type: "events",
      meta: {
        page: result.page,
        limit: result.limit ?? limit,
        total: result.total,
        totalPages: result.totalPages,
      },
    });
  }),
};
