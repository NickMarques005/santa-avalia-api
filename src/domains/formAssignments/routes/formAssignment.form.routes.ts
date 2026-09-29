import { Router } from "express";
import { formAssignmentFormController } from "../controllers/formAssignment.form.controller";

/** Mounted em /events/:eventId/forms/:id/form-assignments (dentro de form.event.routes.ts). */
const formAssignmentFormRouter = Router({ mergeParams: true });

formAssignmentFormRouter.get("/", formAssignmentFormController.listFormAssignments);

export default formAssignmentFormRouter;
