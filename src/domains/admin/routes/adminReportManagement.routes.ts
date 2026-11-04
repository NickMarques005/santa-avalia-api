import { Router } from "express";
import { adminReportManagementController } from "../controllers/adminReportManagement.controller";

const adminReportManagementRouter = Router();

// GET    /admin/reports                          — lista paginada com filtros
adminReportManagementRouter.get("/", adminReportManagementController.listReports);

// GET    /admin/reports/stats                    — cards, gráficos e banner de atenção
adminReportManagementRouter.get("/stats", adminReportManagementController.getStats);

// GET    /admin/reports/filter-options           — eventos e autores com relatórios (filtros da tela)
adminReportManagementRouter.get("/filter-options", adminReportManagementController.getFilterOptions);

// DELETE /admin/reports/batch                    — mover vários para a lixeira (antes de /:id)
adminReportManagementRouter.delete("/batch", adminReportManagementController.trashManyReports);

// POST   /admin/reports/batch/revoke-shares      — revogar links de vários (antes de /:id)
adminReportManagementRouter.post("/batch/revoke-shares", adminReportManagementController.revokeSharesMany);

// POST   /admin/reports/:id/retry                — tentar de novo um relatório que falhou
adminReportManagementRouter.post("/:id/retry", adminReportManagementController.retryReport);

// DELETE /admin/reports/:id                      — mover para a lixeira
adminReportManagementRouter.delete("/:id", adminReportManagementController.trashReport);

export default adminReportManagementRouter;
