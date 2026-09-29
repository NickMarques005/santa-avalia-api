import { Request, Response } from "express";
import { asyncHandler } from "@utils/handlers/async/asyncHandler";
import {
  handleSuccess,
  handleError,
} from "@utils/handlers/response/responseHandler";
import * as eventViewService from "../services/eventView.service";

export const eventViewController = {
  // GET /:id/view — visão do evento com recursos compactos
  retrieveEventView: asyncHandler(async (req: Request, res: Response) => {
    try {
      const uid = req.user?.uid;
      if (!uid) {
        return handleError({
          res,
          status: 401,
          error: "Autenticação necessária.",
        });
      }

      const event = req.event!;
      const visibility = (event as any).settings?.visibility as
        | string
        | undefined;

      if (visibility === "private") {
        const isMember = event.members?.some((m) => m.uid === uid);
        if (!isMember) {
          return handleError({
            res,
            status: 403,
            error: "Acesso restrito a membros do evento.",
          });
        }
      }

      const data = await eventViewService.getEventView(event, uid);
      return handleSuccess({
        res,
        message: "Visualização do evento",
        data,
        type: "event",
      });
    } catch (error: any) {
      return handleError({
        res,
        status: error.statusCode || 500,
        error: error.message || "Erro ao buscar evento",
      });
    }
  }),
};
