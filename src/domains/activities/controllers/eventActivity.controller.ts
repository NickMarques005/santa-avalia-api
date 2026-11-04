import { Request, Response } from "express";
import { asyncHandler } from "@utils/handlers/async/asyncHandler";
import { handleSuccess } from "@utils/handlers/response/responseHandler";
import { parsePageLimit } from "@utils/helpers/parse/query/parsePagination.helper";
import {
  parseActivityDateParam,
  parseActivityFeed,
  parseActivityScope,
  parseActivitySearch,
  parseActivitySort,
  parseActivityUnreadOnly,
  parseResourceActivityPeriod,
} from "../helpers/parseActivityQuery";
import {
  getEventActivityStatsService,
  getResourceActivityTimelineService,
  listEventActivitiesService,
} from "../services/eventActivityQueries.service";

export const eventActivityController = {
  listFeed: asyncHandler(async (req: Request, res: Response) => {
    const eventId = req.event!.id;
    const { page, limit } = parsePageLimit(req);
    const result = await listEventActivitiesService(req.user!.uid, eventId, {
      page,
      limit,
      scope: parseActivityScope(req),
      feed: parseActivityFeed(req),
      search: parseActivitySearch(req),
      sort: parseActivitySort(req),
      unreadOnly: parseActivityUnreadOnly(req),
      startDate: parseActivityDateParam(req, "startDate"),
      endDate: parseActivityDateParam(req, "endDate"),
    });
    return handleSuccess({
      res,
      message: "Atividades do evento listadas",
      data: result.items,
      meta: { page: result.page, limit: result.limit, total: result.total, totalPages: result.totalPages },
      type: "activity",
    });
  }),

  getStats: asyncHandler(async (req: Request, res: Response) => {
    const stats = await getEventActivityStatsService(req.user!.uid, req.event!.id);
    return handleSuccess({ res, message: "Estatísticas de atividades do evento", data: stats, type: "activity" });
  }),

  getResourceActivityTimeline: asyncHandler(async (req: Request, res: Response) => {
    const period = parseResourceActivityPeriod(req);
    const records = await getResourceActivityTimelineService(req.event!.id, period);
    return handleSuccess({
      res,
      message: "Linha do tempo de atividade de recursos",
      data: { period, records },
      type: "resource-activity",
    });
  }),
};
