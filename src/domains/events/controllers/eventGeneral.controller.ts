import { Request, Response } from "express";
import { asyncHandler } from "@utils/handlers/async/asyncHandler";
import { handleSuccess } from "@utils/handlers/response/responseHandler";
import { EventGeneralQueryDto } from "../dtos/eventGeneral.dto";
import * as eventGeneralService from "../services/eventGeneral.service";

export const eventGeneralController = {
  // GET /:id/general?tasksLimit — dados da aba "Geral" da edição (`loadEvent` + `requireEventMember` já rodaram)
  retrieveEventGeneral: asyncHandler(async (req: Request, res: Response) => {
    const query = EventGeneralQueryDto.parse(req.query);
    const data = await eventGeneralService.getEventGeneral(req.event!, query);
    return handleSuccess({ res, message: "Visão geral do evento", data, type: "event" });
  }),
};
