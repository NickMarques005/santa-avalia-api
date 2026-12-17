import { Request, Response } from "express";
import { asyncHandler } from "@utils/handlers/async/asyncHandler";
import { handleSuccess } from "@utils/handlers/response/responseHandler";
import { adminDashboardService } from "../services/adminDashboard.service";
import { DashboardPeriodQuerySchema } from "../dtos/request/adminDashboard.dto";

const send = (res: Response, message: string, data: unknown) =>
  handleSuccess({ res, message, data });

export const adminDashboardController = {
  getStats: asyncHandler(async (_req: Request, res: Response) =>
    send(res, "Números do painel.", await adminDashboardService.getStats()),
  ),

  getEvaluationsTimeline: asyncHandler(async (req: Request, res: Response) => {
    const { period } = DashboardPeriodQuerySchema.parse(req.query);
    return send(
      res,
      "Atividade de avaliações.",
      await adminDashboardService.getEvaluationsTimeline(period),
    );
  }),

  getUserActivity: asyncHandler(async (req: Request, res: Response) => {
    const { period } = DashboardPeriodQuerySchema.parse(req.query);
    return send(
      res,
      "Atividade de usuários.",
      await adminDashboardService.getUserActivity(period),
    );
  }),

  getFormsOverview: asyncHandler(async (_req: Request, res: Response) =>
    send(
      res,
      "Visão geral de formulários.",
      await adminDashboardService.getFormsOverview(),
    ),
  ),

  getProjectsOverview: asyncHandler(async (_req: Request, res: Response) =>
    send(
      res,
      "Visão geral de projetos.",
      await adminDashboardService.getProjectsOverview(),
    ),
  ),

  getEventsAttention: asyncHandler(async (_req: Request, res: Response) =>
    send(
      res,
      "Eventos que precisam de atenção.",
      await adminDashboardService.getEventsAttention(),
    ),
  ),

  getReportsOverview: asyncHandler(async (_req: Request, res: Response) =>
    send(
      res,
      "Visão geral de relatórios.",
      await adminDashboardService.getReportsOverview(),
    ),
  ),
};
