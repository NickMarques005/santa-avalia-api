import { Request, Response } from "express";
import { asyncHandler } from "@utils/handlers/async/asyncHandler";
import {
  handleSuccess,
  handleError,
} from "@utils/handlers/response/responseHandler";
import * as eventCalendarService from "../services/eventCalendar.service";

export const eventCalendarController = {
  // GET /me/calendar — eventos com startDate dentro do range (sem paginação)
  retrieveUserEventsCalendar: asyncHandler(async (req: Request, res: Response) => {
    try {
      const uid = req.user?.uid;
      if (!uid) {
        return handleError({ res, status: 401, error: "Autenticação necessária." });
      }

      const dateFrom = req.query.dateFrom ? String(req.query.dateFrom) : undefined;
      const dateTo = req.query.dateTo ? String(req.query.dateTo) : undefined;

      if (!dateFrom || !dateTo) {
        return handleError({ res, status: 400, error: "Parâmetros dateFrom e dateTo são obrigatórios." });
      }

      // Normaliza para "YYYY-MM-DD" para comparação com period.startDate no banco
      const dateFromNorm = dateFrom.slice(0, 10);
      const dateToNorm = dateTo.slice(0, 10);

      const statusRaw = req.query.status as string | undefined;
      const isPublished =
        statusRaw === "published" ? true
        : statusRaw === "draft" ? false
        : undefined;

      const result = await eventCalendarService.getUserEventsCalendar(uid, dateFromNorm, dateToNorm, isPublished);

      return handleSuccess({
        res,
        message: "Eventos do calendário",
        data: result.data,
        type: "events",
        meta: { counts: result.meta.counts },
      });
    } catch (error: any) {
      return handleError({
        res,
        status: error.statusCode || 500,
        error: error.message || "Erro ao listar eventos do calendário",
      });
    }
  }),

  // GET /me/awaiting-date — eventos sem startDate, ordenados por updatedAt desc
  retrieveUserEventsAwaitingDate: asyncHandler(async (req: Request, res: Response) => {
    try {
      const uid = req.user?.uid;
      if (!uid) {
        return handleError({ res, status: 401, error: "Autenticação necessária." });
      }

      const result = await eventCalendarService.getUserEventsAwaitingDate(uid);

      return handleSuccess({
        res,
        message: "Eventos aguardando data",
        data: result.data,
        type: "events",
        meta: result.meta,
      });
    } catch (error: any) {
      return handleError({
        res,
        status: error.statusCode || 500,
        error: error.message || "Erro ao listar eventos aguardando data",
      });
    }
  }),
};
