import { Request, Response } from "express";
import { Types } from "mongoose";
import { asyncHandler } from "@utils/handlers/async/asyncHandler";
import { handleSuccess } from "@utils/handlers/response/responseHandler";
import { CreateReportScheduleDto, UpdateReportScheduleDto } from "../dtos/reportSchedule.dto";
import {
    createReportScheduleService,
    listMyReportSchedulesService,
    updateReportScheduleService,
    deleteReportScheduleService,
} from "../services/reportSchedule.service";

/** Mounted em /reports/schedules — RDN Relatórios §12. */
export const reportScheduleController = {
    create: asyncHandler(async (req: Request, res: Response) => {
        const dto = CreateReportScheduleDto.parse(req.body);
        const result = await createReportScheduleService(dto, req.user!.uid);
        return handleSuccess({ res, status: 201, message: "Agendamento criado", data: result, type: "report-schedule" });
    }),

    list: asyncHandler(async (req: Request, res: Response) => {
        const eventId = typeof req.query.eventId === "string" && Types.ObjectId.isValid(req.query.eventId) ? req.query.eventId : undefined;
        const result = await listMyReportSchedulesService(req.user!.uid, eventId);
        return handleSuccess({ res, data: result, type: "report-schedule" });
    }),

    update: asyncHandler(async (req: Request, res: Response) => {
        const dto = UpdateReportScheduleDto.parse(req.body);
        const result = await updateReportScheduleService(req.params.scheduleId, dto, req.user!.uid);
        return handleSuccess({ res, message: "Agendamento atualizado", data: result, type: "report-schedule" });
    }),

    remove: asyncHandler(async (req: Request, res: Response) => {
        await deleteReportScheduleService(req.params.scheduleId, req.user!.uid);
        return handleSuccess({ res, message: "Agendamento removido", type: "report-schedule" });
    }),
};
