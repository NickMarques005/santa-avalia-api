import { Request, Response } from "express";
import { asyncHandler } from "@utils/handlers/async/asyncHandler";
import { handleSuccess } from "@utils/handlers/response/responseHandler";
import { EvaluationOverviewQueryDto } from "../dtos/evaluationOverview.dto";
import * as overviewService from "../services/evaluationOverview.service";

/** Mounted em /evaluations/overview — agregado dos eventos do usuário (ver `evaluationOverview.service`). */
export const evaluationOverviewController = {
  // GET /overview/banner
  getBanner: asyncHandler(async (req: Request, res: Response) => {
    const data = await overviewService.getEvaluationsOverviewBanner(req.user!.uid);
    return handleSuccess({ res, message: "Banner da visão geral das avaliações", data, type: "evaluation-overview" });
  }),

  // GET /overview/stats?period=7d|30d|semester|all
  getStats: asyncHandler(async (req: Request, res: Response) => {
    const query = EvaluationOverviewQueryDto.parse(req.query);
    const data = await overviewService.getEvaluationsOverviewStats(req.user!.uid, query);
    return handleSuccess({ res, message: "Indicadores da visão geral das avaliações", data, type: "evaluation-overview" });
  }),

  // GET /overview/chart?period=7d|30d|semester|all
  getChart: asyncHandler(async (req: Request, res: Response) => {
    const query = EvaluationOverviewQueryDto.parse(req.query);
    const data = await overviewService.getEvaluationsOverviewChart(req.user!.uid, query);
    return handleSuccess({ res, message: "Gráfico da visão geral das avaliações", data, type: "evaluation-overview" });
  }),
};
