import { Request, Response } from "express";
import { asyncHandler } from "@utils/handlers/async/asyncHandler";
import { handleSuccess } from "@utils/handlers/response/responseHandler";
import * as eventMainTasksService from "../services/eventMainTasks.service";

export const eventMainTasksController = {
  // GET /:id/progress — checklist fixo de progresso do evento (EventMainTask)
  retrieveEventProgress: asyncHandler(async (req: Request, res: Response) => {
    const event = req.event!;
    const data = await eventMainTasksService.computeEventMainTaskStatuses(event);

    return handleSuccess({
      res,
      message: "Progresso do evento",
      data,
      type: "event",
    });
  }),
};
