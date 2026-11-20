import { Request, Response } from "express";
import { asyncHandler } from "@utils/handlers/async/asyncHandler";
import { handleSuccess } from "@utils/handlers/response/responseHandler";
import { getHomeSummaryService } from "../services/homeSummary.service";
import {
  getInsightsOverviewService,
  listActiveEvaluationsService,
  listEventAveragesService,
  listInsightEventsService,
  listRecentlyEditedService,
  listSubmissionsService,
} from "../services/homeInsights.service";
import { EventAveragesQueryDto, SubmissionsQueryDto } from "../dtos/homeInsights.dto";

export const homeController = {
  // GET /home/summary — eventos em andamento + números dos cards
  summary: asyncHandler(async (req: Request, res: Response) => {
    const data = await getHomeSummaryService(req.user!.uid);
    return handleSuccess({ res, data, type: "home" });
  }),

  // GET /home/insights/events — eventos do comparativo de médias
  insightEvents: asyncHandler(async (req: Request, res: Response) => {
    const data = await listInsightEventsService(req.user!.uid);
    return handleSuccess({ res, data, type: "home" });
  }),

  // GET /home/insights/recently-edited — atalho para os eventos que gerencio
  recentlyEdited: asyncHandler(async (req: Request, res: Response) => {
    const data = await listRecentlyEditedService(req.user!.uid);
    return handleSuccess({ res, data, type: "home" });
  }),

  // GET /home/insights/active-evaluations — sendo preenchidas agora (ou as últimas enviadas)
  activeEvaluations: asyncHandler(async (req: Request, res: Response) => {
    const data = await listActiveEvaluationsService(req.user!.uid);
    return handleSuccess({ res, data, type: "home" });
  }),

  // GET /home/insights/averages?eventIds=a,b — média dos projetos por evento (até 8)
  eventAverages: asyncHandler(async (req: Request, res: Response) => {
    const { eventIds } = EventAveragesQueryDto.parse(req.query);
    const data = await listEventAveragesService(req.user!.uid, eventIds);
    return handleSuccess({ res, data, type: "home" });
  }),

  // GET /home/insights/overview — distribuição, status das avaliações e ranking somando os eventos que gerencio
  overview: asyncHandler(async (req: Request, res: Response) => {
    const data = await getInsightsOverviewService(req.user!.uid);
    return handleSuccess({ res, data, type: "home" });
  }),

  // GET /home/insights/submissions?period= — envios no período (todos os eventos que gerencio)
  submissions: asyncHandler(async (req: Request, res: Response) => {
    const { period } = SubmissionsQueryDto.parse(req.query);
    const data = await listSubmissionsService(req.user!.uid, period);
    return handleSuccess({ res, data, type: "home" });
  }),
};
