import { Request, Response } from "express";
import { asyncHandler } from "@utils/handlers/async/asyncHandler";
import { handleSuccess } from "@utils/handlers/response/responseHandler";
import { EventSessionService } from "../services/eventSession.service";
import {
  UpdateEventSessionDto,
  AssignFormAssignmentsDto,
  ListEventSessionsQueryDto,
  DeleteEventSessionQueryDto,
  PasteEventSessionDto,
} from "../dtos/eventSession.dto";

const parsePageLimit = (req: Request) => {
  const page = Math.max(1, Number(req.query.page ?? 1) || 1);
  const limit = req.query.limit
    ? Math.min(100, Math.max(1, Number(req.query.limit) || 20))
    : 20;
  return { page, limit };
};

export const eventSessionController = {
  listSessions: asyncHandler(async (req: Request, res: Response) => {
    const { search, status, orphaned } = ListEventSessionsQueryDto.parse({
      search: req.query.search,
      status: req.query.status,
      orphaned: req.query.orphaned,
    });
    const eventId = req.params.eventId;
    const { page, limit } = parsePageLimit(req);
    const result = await EventSessionService.listSessionsService(eventId, page, limit, search, status, orphaned);
    const { items, ...meta } = result;
    return handleSuccess({ res, data: items, meta, type: "event-session" });
  }),

  getSessionById: asyncHandler(async (req: Request, res: Response) => {
    const { eventId, id } = req.params;
    const session = await EventSessionService.getSessionByIdService(eventId, id);
    return handleSuccess({ res, data: session, type: "event-session" });
  }),

  updateSession: asyncHandler(async (req: Request, res: Response) => {
    const dto = UpdateEventSessionDto.parse(req.body);
    const { eventId, id } = req.params;
    const updated = await EventSessionService.updateSessionService(eventId, id, dto, req.user?.uid);
    return handleSuccess({ res, message: "Sessão atualizada.", data: updated, type: "event-session" });
  }),

  deleteSession: asyncHandler(async (req: Request, res: Response) => {
    const { discardAssignments } = DeleteEventSessionQueryDto.parse({
      discardAssignments: req.query.discardAssignments,
    });
    const { eventId, id } = req.params;
    await EventSessionService.deleteSessionService(eventId, id, req.user?.uid, { discardAssignments });
    return handleSuccess({ res, message: "Sessão removida." });
  }),

  pasteSession: asyncHandler(async (req: Request, res: Response) => {
    const dto = PasteEventSessionDto.parse(req.body);
    const { eventId, id } = req.params;
    const result = await EventSessionService.pasteSessionService(eventId, id, dto, req.user?.uid);
    return handleSuccess({ res, message: "Informações coladas.", data: result, type: "event-session-paste" });
  }),

  assignFormAssignments: asyncHandler(async (req: Request, res: Response) => {
    const dto = AssignFormAssignmentsDto.parse(req.body);
    const { eventId, id } = req.params;
    const updated = await EventSessionService.assignFormAssignmentsService(
      eventId,
      id,
      dto.formAssignmentIds,
      req.user?.uid,
    );
    return handleSuccess({ res, message: "Vínculos designados.", data: updated, type: "event-session" });
  }),

  removeAssignment: asyncHandler(async (req: Request, res: Response) => {
    const { eventId, id, formAssignmentId } = req.params;
    await EventSessionService.removeAssignmentService(eventId, id, formAssignmentId, req.user?.uid);
    return handleSuccess({ res, message: "Designação removida." });
  }),

  getSessionsForProject: asyncHandler(async (req: Request, res: Response) => {
    const { eventId, projectId } = req.params;
    const sessions = await EventSessionService.getSessionsForProjectService(eventId, projectId);
    return handleSuccess({ res, data: sessions, type: "event-session" });
  }),
};
