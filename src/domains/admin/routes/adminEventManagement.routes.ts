import { Router } from "express";
import { adminEventManagementController } from "../controllers/adminEventManagement.controller";

const adminEventManagementRouter = Router();

// GET    /admin/events - Listar eventos com paginação e filtros
adminEventManagementRouter.get("/", adminEventManagementController.listEvents);

// GET    /admin/events/stats - Estatísticas gerais (deve vir antes de /:id)
adminEventManagementRouter.get(
  "/stats",
  adminEventManagementController.getEventManagementStats,
);

// PATCH  /admin/events/batch/archive - Arquivar em lote (deve vir antes de /:id)
adminEventManagementRouter.patch(
  "/batch/archive",
  adminEventManagementController.archiveManyEvents,
);

// PATCH  /admin/events/batch/unarchive - Desarquivar em lote (deve vir antes de /:id)
adminEventManagementRouter.patch(
  "/batch/unarchive",
  adminEventManagementController.unarchiveManyEvents,
);

// DELETE /admin/events/batch - Mover múltiplos eventos para a lixeira (deve vir antes de /:id)
adminEventManagementRouter.delete(
  "/batch",
  adminEventManagementController.removeManyEventsToTrash,
);

// PATCH  /admin/events/:id/archive - Arquivar (admin-scoped, sem exigir ser organizer)
adminEventManagementRouter.patch(
  "/:id/archive",
  adminEventManagementController.archiveEvent,
);

// PATCH  /admin/events/:id/unarchive
adminEventManagementRouter.patch(
  "/:id/unarchive",
  adminEventManagementController.unarchiveEvent,
);

// DELETE /admin/events/:id - Mover evento para lixeira (soft delete)
adminEventManagementRouter.delete(
  "/:id",
  adminEventManagementController.removeEventToTrash,
);

export default adminEventManagementRouter;
