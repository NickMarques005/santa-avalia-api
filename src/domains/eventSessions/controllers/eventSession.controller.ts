import { Request, Response } from "express";
import { asyncHandler } from "@utils/handlers/async/asyncHandler";
import { handleSuccess, handleError } from "@utils/handlers/response/responseHandler";
import { EventSessionService } from "../services/eventSession.service";
import { UpdateEventSessionDto, AssignFormAssignmentsDto, ListEventSessionsQueryDto } from "../dtos/eventSession.dto";

const parsePageLimit = (req: Request) => {
  const page = Math.max(1, Number(req.query.page ?? 1) || 1);
  const limit = req.query.limit
    ? Math.min(100, Math.max(1, Number(req.query.limit) || 20))
    : 20;
  return { page, limit };
};

export const eventSessionController = {
  listSessions: asyncHandler(async (req: Request, res: Response) => {
    const { search, status } = ListEventSessionsQueryDto.parse({
      search: req.query.search,
      status: req.query.status,
    });
    try {
      const eventId = req.params.eventId;
      const { page, limit } = parsePageLimit(req);
      const result = await EventSessionService.listSessionsService(eventId, page, limit, search, status);
      const { items, ...meta } = result;
      return handleSuccess({ res, data: items, meta, type: "event-session" });
    } catch (error: any) {
      return handleError({ res, status: error.statusCode || 500, error: error.message });
    }
  }),

  getSessionById: asyncHandler(async (req: Request, res: Response) => {
    try {
      const { eventId, id } = req.params;
      const session = await EventSessionService.getSessionByIdService(eventId, id);
      return handleSuccess({ res, data: session, type: "event-session" });
    } catch (error: any) {
      return handleError({ res, status: error.statusCode || 500, error: error.message });
    }
  }),

  updateSession: asyncHandler(async (req: Request, res: Response) => {
    const dto = UpdateEventSessionDto.parse(req.body);
    try {
      const { eventId, id } = req.params;
      const updated = await EventSessionService.updateSessionService(eventId, id, dto, req.user?.uid);
      return handleSuccess({ res, message: "Sessão atualizada.", data: updated, type: "event-session" });
    } catch (error: any) {
      return handleError({ res, status: error.statusCode || 500, error: error.message });
    }
  }),

  deleteSession: asyncHandler(async (req: Request, res: Response) => {
    try {
      const { eventId, id } = req.params;
      await EventSessionService.deleteSessionService(eventId, id, req.user?.uid);
      return handleSuccess({ res, message: "Sessão removida." });
    } catch (error: any) {
      return handleError({ res, status: error.statusCode || 500, error: error.message });
    }
  }),

  assignFormAssignments: asyncHandler(async (req: Request, res: Response) => {
    const dto = AssignFormAssignmentsDto.parse(req.body);
    try {
      const { eventId, id } = req.params;
      const updated = await EventSessionService.assignFormAssignmentsService(
        eventId,
        id,
        dto.formAssignmentIds,
        req.user?.uid,
      );
      return handleSuccess({ res, message: "Vínculos designados.", data: updated, type: "event-session" });
    } catch (error: any) {
      return handleError({ res, status: error.statusCode || 500, error: error.message });
    }
  }),

  removeAssignment: asyncHandler(async (req: Request, res: Response) => {
    try {
      const { eventId, id, formAssignmentId } = req.params;
      await EventSessionService.removeAssignmentService(eventId, id, formAssignmentId, req.user?.uid);
      return handleSuccess({ res, message: "Designação removida." });
    } catch (error: any) {
      return handleError({ res, status: error.statusCode || 500, error: error.message });
    }
  }),

  getSessionsForProject: asyncHandler(async (req: Request, res: Response) => {
    try {
      const { eventId, projectId } = req.params;
      const sessions = await EventSessionService.getSessionsForProjectService(eventId, projectId);
      return handleSuccess({ res, data: sessions, type: "event-session" });
    } catch (error: any) {
      return handleError({ res, status: error.statusCode || 500, error: error.message });
    }
  }),
};
