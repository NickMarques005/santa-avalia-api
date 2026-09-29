import { Request, Response } from "express";
import { asyncHandler } from "@utils/handlers/async/asyncHandler";
import { handleSuccess } from "@utils/handlers/response/responseHandler";
import {
  ActivityLastSeenQueryDto,
  MarkAllSeenDto,
  MarkSeenUpToDto,
  MarkSingleReadDto,
  ToggleUnmarkedDto,
} from "../dtos/activityLastSeen.dto";
import {
  getLastSeenService,
  markAllSeenService,
  markSeenUpToService,
  markSingleReadService,
  toggleUnmarkedService,
} from "../services/activityLastSeen.service";

export const activityLastSeenController = {
  get: asyncHandler(async (req: Request, res: Response) => {
    const { scope, eventId } = ActivityLastSeenQueryDto.parse(req.query);
    const result = await getLastSeenService(req.user!.uid, scope, eventId);
    return handleSuccess({ res, data: result, type: "activity-last-seen" });
  }),

  markSeen: asyncHandler(async (req: Request, res: Response) => {
    const { scope, eventId, activityId } = MarkSeenUpToDto.parse(req.body);
    const result = await markSeenUpToService(req.user!.uid, scope, eventId, activityId);
    return handleSuccess({
      res,
      message: "Atividade marcada como lida",
      data: result,
      type: "activity-last-seen",
    });
  }),

  markSingleRead: asyncHandler(async (req: Request, res: Response) => {
    const { scope, eventId, activityId } = MarkSingleReadDto.parse(req.body);
    const result = await markSingleReadService(req.user!.uid, scope, eventId, activityId);
    return handleSuccess({
      res,
      message: "Atividade marcada como lida",
      data: result,
      type: "activity-last-seen",
    });
  }),

  markAllSeen: asyncHandler(async (req: Request, res: Response) => {
    const { scope, eventId } = MarkAllSeenDto.parse(req.body);
    const result = await markAllSeenService(req.user!.uid, scope, eventId);
    return handleSuccess({
      res,
      message: "Todas as atividades marcadas como lidas",
      data: result,
      type: "activity-last-seen",
    });
  }),

  toggleUnmarked: asyncHandler(async (req: Request, res: Response) => {
    const { scope, eventId, activityId } = ToggleUnmarkedDto.parse(req.body);
    const result = await toggleUnmarkedService(req.user!.uid, scope, eventId, activityId);
    return handleSuccess({
      res,
      message: "Estado de leitura da atividade atualizado",
      data: result,
      type: "activity-last-seen",
    });
  }),
};
