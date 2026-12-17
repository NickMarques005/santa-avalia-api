import { Router } from "express";
import { adminDashboardController } from "../controllers/adminDashboard.controller";

const adminDashboardRouter = Router();

// Painel do admin — cada seção carrega o próprio endpoint (somente leitura).
adminDashboardRouter.get("/stats", adminDashboardController.getStats);
adminDashboardRouter.get("/evaluations-timeline", adminDashboardController.getEvaluationsTimeline);
adminDashboardRouter.get("/user-activity", adminDashboardController.getUserActivity);
adminDashboardRouter.get("/forms-overview", adminDashboardController.getFormsOverview);
adminDashboardRouter.get("/projects-overview", adminDashboardController.getProjectsOverview);
adminDashboardRouter.get("/events-attention", adminDashboardController.getEventsAttention);
adminDashboardRouter.get("/reports-overview", adminDashboardController.getReportsOverview);

export default adminDashboardRouter;
