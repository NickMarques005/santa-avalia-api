import { Router } from "express";
import { adminEventBinController } from "../controllers/adminEventBin.controller";

const adminEventBinRouter = Router();

// GET    /admin/events/bin              — lista lixeira
adminEventBinRouter.get("/", adminEventBinController.listBinEvents);

// PATCH  /admin/events/bin/restore-all       — restaurar todos (deve vir antes de /:id)
adminEventBinRouter.patch(
  "/restore-all",
  adminEventBinController.restoreAllEvents,
);

// PATCH  /admin/events/bin/batch/restore     — restaurar múltiplos (deve vir antes de /:id)
adminEventBinRouter.patch(
  "/batch/restore",
  adminEventBinController.restoreManyEvents,
);

// PATCH  /admin/events/bin/:id/restore  — restaurar individual
adminEventBinRouter.patch("/:id/restore", adminEventBinController.restoreEvent);

// DELETE /admin/events/bin              — esvaziar lixeira (deve vir antes de /:id)
adminEventBinRouter.delete("/", adminEventBinController.emptyBin);

// DELETE /admin/events/bin/batch        — excluir permanentemente múltiplos (deve vir antes de /:id)
adminEventBinRouter.delete(
  "/batch",
  adminEventBinController.permanentDeleteManyEvents,
);

// DELETE /admin/events/bin/:id          — deletar permanentemente
adminEventBinRouter.delete("/:id", adminEventBinController.permanentDeleteEvent);

export default adminEventBinRouter;
