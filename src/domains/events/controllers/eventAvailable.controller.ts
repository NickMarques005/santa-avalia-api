import { Request, Response } from "express";
import { asyncHandler } from "@utils/handlers/async/asyncHandler";
import {
  handleSuccess,
  handleError,
} from "@utils/handlers/response/responseHandler";
import * as eventAvailableService from "../services/eventAvailable.service";
import { parseSort } from "@utils/helpers/parse/query/parseSort.helper";
import { parseEventStatus } from "../helpers/parseQuery";
import { parsePageLimit } from "@utils/helpers/parse/query/parsePagination.helper";
import { AvailableEventsQueryOpts } from "../types/event.query.types";
import { isValidPeriodFilterValue } from "@app-types/controls/filter.types";

export const eventAvailableController = {
  // GET /available/highlights — stats globais de eventos (in_progress e startingSoon), independente dos filtros de listagem
  retrieveAvailableEventsHighlights: asyncHandler(async (req: Request, res: Response) => {
    try {
      const uid = req.user?.uid;
      if (!uid) {
        return handleError({ res, status: 401, error: "Autenticação necessária." });
      }
      const data = await eventAvailableService.getAvailableEventsHighlights(uid);
      return handleSuccess({
        res,
        message: "Highlights de eventos disponíveis",
        data,
        type: "event_highlights",
      });
    } catch (error: any) {
      return handleError({
        res,
        status: error.statusCode || 500,
        error: error.message || "Erro ao buscar highlights de eventos",
      });
    }
  }),

  // GET /available — todos os eventos públicos do app com filtros, busca e paginação
  retrieveAvailableEvents: asyncHandler(async (req: Request, res: Response) => {
    try {
      const uid = req.user?.uid;
      if (!uid) {
        return handleError({
          res,
          status: 401,
          error: "Autenticação necessária.",
        });
      }

      const { page, limit: rawLimit } = parsePageLimit(req);
      const limit = rawLimit > 0 ? rawLimit : 20;
      const sort = parseSort(req);
      const status = parseEventStatus(req);
      const search = req.query.search ? String(req.query.search) : undefined;

      const isPublishedRaw = req.query.isPublished;
      const isPublished =
        isPublishedRaw === "true"
          ? true
          : isPublishedRaw === "false"
            ? false
            : undefined;

      const periodRaw = req.query.period;
      const period = isValidPeriodFilterValue(periodRaw) ? periodRaw : undefined;

      const updatedPeriodRaw = req.query.updatedPeriod;
      const updatedPeriod = isValidPeriodFilterValue(updatedPeriodRaw) ? updatedPeriodRaw : undefined;

      const savedOnly = req.query.savedOnly === "true";

      const opts: AvailableEventsQueryOpts = {
        sort,
        status,
        search,
        isPublished,
        period,
        updatedPeriod,
        savedOnly,
      };

      const result = await eventAvailableService.getAvailableEventsPaginated(
        uid,
        page,
        limit,
        opts,
      );
      return handleSuccess({
        res,
        message: "Eventos disponíveis",
        data: result.events,
        type: "events",
        meta: {
          page: result.page,
          limit: result.limit,
          total: result.total,
          totalPages: result.totalPages,
          counts: result.counts,
        },
      });
    } catch (error: any) {
      return handleError({
        res,
        status: error.statusCode || 500,
        error: error.message || "Erro ao listar eventos disponíveis",
      });
    }
  }),
};
