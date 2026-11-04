import { Request, Response } from "express";
import { asyncHandler } from "@utils/handlers/async/asyncHandler";
import { handleSuccess } from "@utils/handlers/response/responseHandler";
import { FormAssignmentService } from "../services/formAssignment.service";
import { CreateFormAssignmentDto } from "../dtos/formAssignment.dto";

/** Mounted em /events/:eventId/projects/:projectId/form-assignments. */
export const formAssignmentProjectController = {
  createFormAssignment: asyncHandler(async (req: Request, res: Response) => {
    const eventId = req.params.eventId;
    const projectId = req.params.projectId;
    const uid = req.user!.uid;
    const dto = CreateFormAssignmentDto.parse(req.body);
    const created = await FormAssignmentService.createFormAssignmentService({
      eventId,
      projectId,
      formId: dto.formId,
      gradedEvaluators: dto.gradedEvaluators,
      accessMode: dto.accessMode,
      openEvaluatorsLimit: dto.openEvaluatorsLimit,
      restrictedToSessionPeriod: dto.restrictedToSessionPeriod,
      relativeWeight: dto.relativeWeight,
      eventMembers: req.event?.members ?? [],
      event: req.event,
      createdBy: uid,
    });
    return handleSuccess({
      res,
      status: 201,
      message: "Formulário vinculado ao projeto",
      data: created,
      type: "form-assignment",
    });
  }),

  listFormAssignments: asyncHandler(async (req: Request, res: Response) => {
    const projectId = req.params.projectId;
    const items = await FormAssignmentService.listFormAssignmentsByProjectService(projectId);
    return handleSuccess({ res, message: "Vínculos listados", data: items, type: "form-assignment" });
  }),
};
