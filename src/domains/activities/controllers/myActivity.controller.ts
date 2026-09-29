import { Request, Response } from "express";
import { asyncHandler } from "@utils/handlers/async/asyncHandler";
import { handleError, handleSuccess } from "@utils/handlers/response/responseHandler";
import { parsePageLimit } from "@utils/helpers/parse/query/parsePagination.helper";
import {
  parseActivityDateParam,
  parseActivityEntityFilter,
  parseActivitySearch,
  parseActivitySort,
  parseActivityUnreadOnly,
} from "../helpers/parseActivityQuery";
import {
  getMyActivityStatsService,
  listMyActivitiesService,
  markUserActivityReadService,
} from "../services/myActivityFeed.service";

export const myActivityController = {
  listFeed: asyncHandler(async (req: Request, res: Response) => {
    const { page, limit } = parsePageLimit(req);
    const result = await listMyActivitiesService(req.user!.uid, {
      page,
      limit,
      entityFilter: parseActivityEntityFilter(req),
      search: parseActivitySearch(req),
      sort: parseActivitySort(req),
      unreadOnly: parseActivityUnreadOnly(req),
      startDate: parseActivityDateParam(req, "startDate"),
      endDate: parseActivityDateParam(req, "endDate"),
    });
    return handleSuccess({
      res,
      message: "Minhas atividades listadas",
      data: result.items,
      meta: { page: result.page, limit: result.limit, total: result.total, totalPages: result.totalPages },
      type: "activity",
    });
  }),

  getStats: asyncHandler(async (req: Request, res: Response) => {
    const stats = await getMyActivityStatsService(req.user!.uid);
    return handleSuccess({ res, message: "Estatísticas de minhas atividades", data: stats, type: "activity" });
  }),

  /** UserActivity tem `isRead` próprio (1 leitor só) — não passa por ActivityLastSeen. */
  markRead: asyncHandler(async (req: Request, res: Response) => {
    const { id } = req.params;
    const read = req.body?.read === undefined ? true : Boolean(req.body.read);
    const updated = await markUserActivityReadService(req.user!.uid, id, read);
    if (!updated) {
      return handleError({ res, status: 404, error: "Atividade não encontrada." });
    }
    return handleSuccess({
      res,
      message: read ? "Atividade marcada como lida" : "Atividade marcada como não lida",
      data: updated,
      type: "activity",
    });
  }),
};
