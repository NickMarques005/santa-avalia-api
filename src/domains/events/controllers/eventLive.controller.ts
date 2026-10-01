import { Request, Response } from "express";
import { asyncHandler } from "@utils/handlers/async/asyncHandler";
import { handleSuccess, handleError } from "@utils/handlers/response/responseHandler";
import * as eventLiveService from "../services/eventLive.service";

export const eventLiveController = {
  // GET /:id/live — casca do evento em andamento (membros; `loadEvent` + `requireEventMember` já rodaram)
  retrieveLive: asyncHandler(async (req: Request, res: Response) => {
    try {
      const data = await eventLiveService.getEventLive(req.event!, req.user!.uid);
      return handleSuccess({ res, message: "Evento em andamento", data, type: "event" });
    } catch (error: any) {
      return handleError({
        res,
        status: error.statusCode || 500,
        error: error.message || "Erro ao carregar o evento em andamento",
      });
    }
  }),
};
