import { Request, Response } from "express";
import { asyncHandler } from "@utils/handlers/async/asyncHandler";
import { handleSuccess } from "@utils/handlers/response/responseHandler";
import { parsePageLimit } from "@utils/helpers/parse/query/parsePagination.helper";
import { TaskQueriesService } from "../services/taskQueries.service";
import {
  parseEventIdsFilter,
  parseTaskLimit,
  parseTaskOverdueFilter,
  parseTaskPriorityFilter,
  parseTaskSort,
  parseTaskStatusFilter,
} from "../helpers/parseTaskQuery";

export const taskDashboardController = {
  listMine: asyncHandler(async (req: Request, res: Response) => {
    const uid = req.user!.uid;
    const { page, limit } = parsePageLimit(req);
    const result = await TaskQueriesService.listMyTasksService(uid, {
      page,
      limit,
      status: parseTaskStatusFilter(req),
      priority: parseTaskPriorityFilter(req),
      overdueOnly: parseTaskOverdueFilter(req),
      sort: parseTaskSort(req),
    });
    return handleSuccess({
      res,
      message: "Tarefas listadas",
      data: result.items,
      meta: { page: result.page, limit: result.limit, total: result.total, totalPages: result.totalPages },
      type: "task",
    });
  }),

  listAssigned: asyncHandler(async (req: Request, res: Response) => {
    const uid = req.user!.uid;
    const { page, limit } = parsePageLimit(req);
    // ?recentDoneDays=N (1–90): recorte da checklist do Home — abertas + concluídas nos últimos N dias.
    const rawDays = Number(req.query.recentDoneDays);
    const recentDoneDays = Number.isInteger(rawDays) && rawDays >= 1 && rawDays <= 90 ? rawDays : undefined;
    const result = await TaskQueriesService.listAssignedTasksService(uid, {
      page,
      limit,
      status: parseTaskStatusFilter(req),
      recentDoneDays,
    });
    return handleSuccess({
      res,
      message: "Tarefas atribuídas listadas",
      data: result.items,
      // fallback "recentDone": recorte vazio → são as últimas concluídas (a checklist mostra "tudo em dia").
      meta: {
        page: result.page,
        limit: result.limit,
        total: result.total,
        totalPages: result.totalPages,
        ...(result.fallback ? { fallback: result.fallback } : {}),
      },
      type: "task",
    });
  }),

  listEvents: asyncHandler(async (req: Request, res: Response) => {
    const uid = req.user!.uid;
    const { page, limit } = parsePageLimit(req);
    const result = await TaskQueriesService.listEventScopedTasksService(uid, {
      page,
      limit,
      status: parseTaskStatusFilter(req),
      priority: parseTaskPriorityFilter(req),
      overdueOnly: parseTaskOverdueFilter(req),
      sort: parseTaskSort(req),
      eventIds: parseEventIdsFilter(req),
    });
    return handleSuccess({
      res,
      message: "Tarefas de eventos listadas",
      data: result.items,
      meta: { page: result.page, limit: result.limit, total: result.total, totalPages: result.totalPages },
      type: "task",
    });
  }),

  listEventsPending: asyncHandler(async (req: Request, res: Response) => {
    const uid = req.user!.uid;
    const items = await TaskQueriesService.listEventsWithPendingTasksService(uid);
    return handleSuccess({ res, message: "Eventos com tarefas pendentes listados", data: items, type: "task" });
  }),

  getOverviewSummary: asyncHandler(async (req: Request, res: Response) => {
    const uid = req.user!.uid;
    const summary = await TaskQueriesService.getTasksOverviewSummaryService(uid);
    return handleSuccess({ res, message: "Resumo de tarefas", data: summary, type: "task" });
  }),

  listUrgent: asyncHandler(async (req: Request, res: Response) => {
    const uid = req.user!.uid;
    const limit = parseTaskLimit(req, 7, 50);
    const items = await TaskQueriesService.listUrgentTasksService(uid, limit);
    return handleSuccess({ res, message: "Tarefas urgentes listadas", data: items, type: "task" });
  }),

  listRecentActivity: asyncHandler(async (req: Request, res: Response) => {
    const uid = req.user!.uid;
    const limit = parseTaskLimit(req, 10, 50);
    const items = await TaskQueriesService.listRecentTaskActivityService(uid, limit);
    return handleSuccess({ res, message: "Atividade recente de tarefas listada", data: items, type: "task" });
  }),
};
