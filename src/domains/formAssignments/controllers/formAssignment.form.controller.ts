import { Request, Response } from "express";
import { asyncHandler } from "@utils/handlers/async/asyncHandler";
import { handleSuccess } from "@utils/handlers/response/responseHandler";
import { FormAssignmentService } from "../services/formAssignment.service";

/** Mounted em /events/:eventId/forms/:id/form-assignments. */
export const formAssignmentFormController = {
  listFormAssignments: asyncHandler(async (req: Request, res: Response) => {
    const formId = req.params.id;
    const items = await FormAssignmentService.listFormAssignmentsByFormService(formId);
    return handleSuccess({ res, message: "Vínculos listados", data: items, type: "form-assignment" });
  }),
};
