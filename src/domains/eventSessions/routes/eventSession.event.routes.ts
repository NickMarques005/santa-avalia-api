import { Router } from "express";
import { eventSessionController } from "../controllers/eventSession.controller";
import { loadEvent } from "@middlewares/loadEvent.middleware";
import { requireEventPermission } from "@middlewares/requireEventPermission.middleware";

/** Mounted em /events/:eventId/sessions. */
const eventSessionEventRouter = Router({ mergeParams: true });

// Leitura: qualquer membro autenticado (mesmo padrão de formAssignments/schedule antigo).
eventSessionEventRouter.get("/", eventSessionController.listSessions);
eventSessionEventRouter.get("/:id", eventSessionController.getSessionById);

eventSessionEventRouter.patch(
  "/:id",
  loadEvent,
  requireEventPermission("canManageSessions"),
  eventSessionController.updateSession,
);

eventSessionEventRouter.post(
  "/:id/assign",
  loadEvent,
  requireEventPermission("canManageSessions"),
  eventSessionController.assignFormAssignments,
);

eventSessionEventRouter.delete(
  "/:id/assignments/:formAssignmentId",
  loadEvent,
  requireEventPermission("canManageSessions"),
  eventSessionController.removeAssignment,
);

// Delete direto de sessão só é permitido para órfãs (checado no service).
eventSessionEventRouter.delete(
  "/:id",
  loadEvent,
  requireEventPermission("canManageSessions"),
  eventSessionController.deleteSession,
);

export default eventSessionEventRouter;
