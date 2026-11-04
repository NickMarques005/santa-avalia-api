import { Router } from "express";
import { adminReportBinController } from "../controllers/adminReportBin.controller";

const adminReportBinRouter = Router();

// GET    /admin/reports/bin                   — lista da lixeira
adminReportBinRouter.get("/", adminReportBinController.listBinReports);

// GET    /admin/reports/bin/stats             — totais do cabeçalho (antes de /:id)
adminReportBinRouter.get("/stats", adminReportBinController.getBinStats);

// PATCH  /admin/reports/bin/restore-all       — restaurar todos (antes de /:id)
adminReportBinRouter.patch("/restore-all", adminReportBinController.restoreAllReports);

// PATCH  /admin/reports/bin/batch/restore     — restaurar vários (antes de /:id)
adminReportBinRouter.patch("/batch/restore", adminReportBinController.restoreManyReports);

// PATCH  /admin/reports/bin/:id/restore       — restaurar um
adminReportBinRouter.patch("/:id/restore", adminReportBinController.restoreReport);

// DELETE /admin/reports/bin                   — esvaziar lixeira (antes de /:id)
adminReportBinRouter.delete("/", adminReportBinController.emptyBin);

// DELETE /admin/reports/bin/batch             — excluir vários de vez (antes de /:id)
adminReportBinRouter.delete("/batch", adminReportBinController.permanentDeleteManyReports);

// DELETE /admin/reports/bin/:id               — excluir um de vez
adminReportBinRouter.delete("/:id", adminReportBinController.permanentDeleteReport);

export default adminReportBinRouter;
