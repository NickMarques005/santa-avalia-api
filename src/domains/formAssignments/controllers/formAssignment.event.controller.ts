import { Request, Response } from "express";
import { asyncHandler } from "@utils/handlers/async/asyncHandler";
import { handleSuccess } from "@utils/handlers/response/responseHandler";
import { FormAssignmentService } from "../services/formAssignment.service";
import {
  BulkCreateFormAssignmentsDto,
  BulkDeleteFormAssignmentsDto,
  BulkUpdateAccessModeDto,
  UpdateFormAssignmentDto,
} from "../dtos/formAssignment.dto";
import { EventSessionService } from "@domains/eventSessions/services/eventSession.service";

const parsePageLimit = (req: Request) => {
  const page = Math.max(1, Number(req.query.page ?? 1) || 1);
  const limit = req.query.limit
    ? Math.min(100, Math.max(1, Number(req.query.limit) || 20))
    : 20;
  return { page, limit };
};

/** Mounted em /events/:eventId/form-assignments. */
export const formAssignmentEventController = {
  listFormAssignmentsForEvent: asyncHandler(async (req: Request, res: Response) => {
    const eventId = req.params.eventId;
    const { page, limit } = parsePageLimit(req);
    const search = typeof req.query.search === "string" ? req.query.search : undefined;
    const projectId = typeof req.query.projectId === "string" ? req.query.projectId : undefined;
    const sessionId = typeof req.query.sessionId === "string" ? req.query.sessionId : undefined;
    const unassignedOnly = req.query.unassignedOnly === "true";

    const result = await FormAssignmentService.listFormAssignmentsForEventService({
      eventId,
      search,
      projectId,
      sessionId,
      unassignedOnly,
      page,
      limit,
    });
    const { items, ...meta } = result;
    return handleSuccess({ res, data: items, meta, type: "form-assignment" });
  }),

  getSessionForFormAssignment: asyncHandler(async (req: Request, res: Response) => {
    const { eventId, id } = req.params;
    const result = await EventSessionService.getSessionForFormAssignmentService(eventId, id);
    return handleSuccess({ res, data: result, type: "event-session" });
  }),

  // Detalhe denormalizado de 1 vínculo — alimenta a página dedicada
  // /projetos/vinculos/:id no frontend.
  getFormAssignmentDetail: asyncHandler(async (req: Request, res: Response) => {
    const { eventId, id } = req.params;
    const result = await FormAssignmentService.getFormAssignmentDetailService(id, eventId);
    return handleSuccess({ res, data: result, type: "form-assignment" });
  }),

  updateFormAssignment: asyncHandler(async (req: Request, res: Response) => {
    const eventId = req.params.eventId;
    const { id } = req.params;
    const uid = req.user!.uid;
    const dto = UpdateFormAssignmentDto.parse(req.body);
    const updated = await FormAssignmentService.updateFormAssignmentService(
      id,
      eventId,
      dto,
      req.event?.members ?? [],
      uid,
      req.event,
    );
    return handleSuccess({ res, message: "Vínculo atualizado", data: updated, type: "form-assignment" });
  }),

  deleteFormAssignment: asyncHandler(async (req: Request, res: Response) => {
    const eventId = req.params.eventId;
    const { id } = req.params;
    const uid = req.user!.uid;
    await FormAssignmentService.deleteFormAssignmentService(id, eventId, uid);
    return handleSuccess({ res, message: "Vínculo removido" });
  }),

  bulkDeleteFormAssignments: asyncHandler(async (req: Request, res: Response) => {
    const eventId = req.params.eventId;
    const uid = req.user!.uid;
    const { assignmentIds } = BulkDeleteFormAssignmentsDto.parse(req.body);
    const result = await FormAssignmentService.bulkDeleteFormAssignmentsService(assignmentIds, eventId, uid);
    return handleSuccess({
      res,
      message: `${result.deletedCount} vínculo(s) removido(s)`,
      data: result,
      type: "form-assignment",
    });
  }),

  bulkUpdateAccessMode: asyncHandler(async (req: Request, res: Response) => {
    const eventId = req.params.eventId;
    const uid = req.user!.uid;
    const { assignmentIds, accessMode } = BulkUpdateAccessModeDto.parse(req.body);
    const result = await FormAssignmentService.bulkUpdateAccessModeService(assignmentIds, accessMode, eventId, uid, req.event);
    return handleSuccess({
      res,
      message: `${result.updatedIds.length} vínculo(s) atualizado(s)`,
      data: result,
      type: "form-assignment",
    });
  }),

  bulkCreateFormAssignments: asyncHandler(async (req: Request, res: Response) => {
    const eventId = req.params.eventId;
    const uid = req.user!.uid;
    const { items } = BulkCreateFormAssignmentsDto.parse(req.body);
    const result = await FormAssignmentService.bulkCreateFormAssignmentsService(
      items,
      eventId,
      req.event?.members ?? [],
      uid,
      req.event,
    );
    return handleSuccess({
      res,
      status: 201,
      message: `${result.createdCount} vínculo(s) criado(s)`,
      data: result,
      type: "form-assignment",
    });
  }),
};
