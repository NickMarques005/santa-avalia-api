import { Request, Response } from "express";
import { asyncHandler } from "@utils/handlers/async/asyncHandler";
import { handleSuccess, handleError } from "@utils/handlers/response/responseHandler";
import { parsePageLimit } from "@utils/helpers/parse/query/parsePagination.helper";
import { EventScheduleStatus } from "@app-types/features/schedule/eventSchedule.types";
import * as scheduleService from "../services/eventSchedule.service";
import { GenerateScheduleDto, UpdateScheduleDto } from "../dtos/eventSchedule.dto";

const VALID_STATUSES: EventScheduleStatus[] = [
  "scheduled",
  "started",
  "completed",
  "cancelled",
  "failed",
];

export const eventScheduleController = {
  getAllSchedules: asyncHandler(async (req: Request, res: Response) => {
    try {
      const eventId = req.params.eventId ?? req.params.id;
      const { page, limit } = parsePageLimit(req);
      const rawStatus = req.query.status as string | undefined;
      const status =
        rawStatus && VALID_STATUSES.includes(rawStatus as EventScheduleStatus)
          ? (rawStatus as EventScheduleStatus)
          : undefined;

      const result = await scheduleService.listSchedulesService({ eventId, status, page, limit });
      return handleSuccess({ res, data: result, type: "eventSchedule" });
    } catch (error: any) {
      return handleError({ res, status: error.statusCode || 500, error: error.message });
    }
  }),

  getScheduleById: asyncHandler(async (req: Request, res: Response) => {
    try {
      const eventId = req.params.eventId ?? req.params.id;
      const { scheduleId } = req.params;
      const schedule = await scheduleService.getScheduleByIdService(eventId, scheduleId);
      return handleSuccess({ res, data: schedule, type: "eventSchedule" });
    } catch (error: any) {
      return handleError({ res, status: error.statusCode || 500, error: error.message });
    }
  }),

  generateSchedules: asyncHandler(async (req: Request, res: Response) => {
    try {
      const eventId = req.params.eventId ?? req.params.id;
      const dto = GenerateScheduleDto.parse(req.body);
      const created = await scheduleService.generateSchedulesService(
        eventId,
        dto.windowStart,
        dto.windowEnd,
      );
      return handleSuccess({
        res,
        status: 201,
        message: `${created.length} agendamento(s) gerado(s).`,
        data: created,
        type: "eventSchedule",
      });
    } catch (error: any) {
      return handleError({ res, status: error.statusCode || 500, error: error.message });
    }
  }),

  updateSchedule: asyncHandler(async (req: Request, res: Response) => {
    try {
      const eventId = req.params.eventId ?? req.params.id;
      const { scheduleId } = req.params;
      const dto = UpdateScheduleDto.parse(req.body);
      const updated = await scheduleService.updateScheduleService(eventId, scheduleId, dto);
      return handleSuccess({ res, message: "Agendamento atualizado.", data: updated, type: "eventSchedule" });
    } catch (error: any) {
      return handleError({ res, status: error.statusCode || 500, error: error.message });
    }
  }),

  cancelSchedule: asyncHandler(async (req: Request, res: Response) => {
    try {
      const eventId = req.params.eventId ?? req.params.id;
      const { scheduleId } = req.params;
      const cancelled = await scheduleService.cancelScheduleService(eventId, scheduleId);
      return handleSuccess({ res, message: "Agendamento cancelado.", data: cancelled, type: "eventSchedule" });
    } catch (error: any) {
      return handleError({ res, status: error.statusCode || 500, error: error.message });
    }
  }),

  deleteSchedule: asyncHandler(async (req: Request, res: Response) => {
    try {
      const eventId = req.params.eventId ?? req.params.id;
      const { scheduleId } = req.params;
      await scheduleService.deleteScheduleService(eventId, scheduleId);
      return handleSuccess({ res, message: "Agendamento removido.", type: "eventSchedule" });
    } catch (error: any) {
      return handleError({ res, status: error.statusCode || 500, error: error.message });
    }
  }),
};
