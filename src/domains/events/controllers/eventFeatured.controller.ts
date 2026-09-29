import { Request, Response } from "express";
import { asyncHandler } from "@utils/handlers/async/asyncHandler";
import {
  handleSuccess,
  handleError,
} from "@utils/handlers/response/responseHandler";
import * as eventFeaturedService from "../services/eventFeatured.service";
import { parsePageLimit } from "@utils/helpers/parse/query/parsePagination.helper";

export const eventFeaturedController = {
  // PATCH /:id/featured — inverte isFeatured do evento (apenas admin)
  toggleEventFeatured: asyncHandler(async (req: Request, res: Response) => {
    try {
      const eventId = req.event!.id;
      const result = await eventFeaturedService.toggleEventFeatured(eventId);
      return handleSuccess({
        res,
        message: "Destaque do evento atualizado",
        data: result,
        type: "event",
      });
    } catch (error: any) {
      return handleError({
        res,
        status: error.statusCode || 500,
        error: error.message || "Erro ao atualizar destaque do evento",
      });
    }
  }),

  // GET /featured — lista eventos em destaque (paginado, público-authenticated)
  retrieveFeaturedEvents: asyncHandler(async (req: Request, res: Response) => {
    try {
      const uid = req.user?.uid;
      if (!uid) {
        return handleError({
          res,
          status: 401,
          error: "Autenticação necessária.",
        });
      }
      const { page, limit } = parsePageLimit(req);
      const result = await eventFeaturedService.getFeaturedEventsPaginated(
        uid,
        page,
        limit,
      );
      return handleSuccess({
        res,
        message: "Eventos em destaque",
        data: result.events,
        type: "events",
        meta: {
          page: result.page,
          limit: result.limit,
          total: result.total,
          totalPages: result.totalPages,
        },
      });
    } catch (error: any) {
      return handleError({
        res,
        status: error.statusCode || 500,
        error: error.message || "Erro ao listar eventos em destaque",
      });
    }
  }),
};
