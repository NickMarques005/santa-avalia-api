import { Router } from "express";
import { formAssignmentProjectController } from "../controllers/formAssignment.project.controller";
import { loadEvent } from "@middlewares/loadEvent.middleware";
import { requireEventPermission } from "@middlewares/requireEventPermission.middleware";

/** Mounted em /events/:eventId/projects/:projectId/form-assignments (dentro de project.event.routes.ts). */
const formAssignmentProjectRouter = Router({ mergeParams: true });

formAssignmentProjectRouter.get("/", formAssignmentProjectController.listFormAssignments);

formAssignmentProjectRouter.post(
  "/",
  loadEvent,
  requireEventPermission("canManageResources"),
  formAssignmentProjectController.createFormAssignment,
);

export default formAssignmentProjectRouter;
