import { Router } from "express";
import { formAssignmentEventController } from "../controllers/formAssignment.event.controller";
import { loadEvent } from "@middlewares/loadEvent.middleware";
import { requireEventPermission } from "@middlewares/requireEventPermission.middleware";

/** Mounted em /events/:eventId/form-assignments. */
const formAssignmentEventRouter = Router({ mergeParams: true });

// Leitura: qualquer membro autenticado (RDN Sessões do Evento, checklist #1).
formAssignmentEventRouter.get("/", formAssignmentEventController.listFormAssignmentsForEvent);
formAssignmentEventRouter.get("/:id/session", formAssignmentEventController.getSessionForFormAssignment);
formAssignmentEventRouter.get("/:id", formAssignmentEventController.getFormAssignmentDetail);

formAssignmentEventRouter.patch(
  "/:id",
  loadEvent,
  requireEventPermission("canManageResources"),
  formAssignmentEventController.updateFormAssignment,
);

// Bulk-delete/bulk-create: registrados antes de "/:id" pra não serem
// capturados como :id="batch".
formAssignmentEventRouter.delete(
  "/batch",
  loadEvent,
  requireEventPermission("canManageResources"),
  formAssignmentEventController.bulkDeleteFormAssignments,
);

formAssignmentEventRouter.post(
  "/batch",
  loadEvent,
  requireEventPermission("canManageResources"),
  formAssignmentEventController.bulkCreateFormAssignments,
);

formAssignmentEventRouter.delete(
  "/:id",
  loadEvent,
  requireEventPermission("canManageResources"),
  formAssignmentEventController.deleteFormAssignment,
);

export default formAssignmentEventRouter;
