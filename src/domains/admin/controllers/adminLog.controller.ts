import { Request, Response } from "express";
import { asyncHandler } from "@utils/handlers/async/asyncHandler";
import { handleSuccess } from "@utils/handlers/response/responseHandler";
import { getLogSummary, listLogs } from "@domains/logs/services/appLog.service";
import { APP_LOG_RETENTION_DAYS } from "@domains/logs/models/appLog.model";
import { ListAdminLogsQuerySchema } from "../dtos/request/adminLog.dto";

export const adminLogController = {
  listLogs: asyncHandler(async (req: Request, res: Response) => {
    const { from, to, ...query } = ListAdminLogsQuerySchema.parse(req.query);
    const result = await listLogs({
      ...query,
      from: from ? new Date(`${from}T00:00:00.000Z`) : undefined,
      to: to ? new Date(`${to}T23:59:59.999Z`) : undefined,
    });

    return handleSuccess({
      res,
      message: "Registros listados com sucesso.",
      data: result.items,
      meta: { total: result.total, page: query.page, limit: query.limit, totalPages: Math.ceil(result.total / query.limit) },
      type: "logs",
    });
  }),

  getSummary: asyncHandler(async (_req: Request, res: Response) => {
    return handleSuccess({ res, data: await getLogSummary(APP_LOG_RETENTION_DAYS), type: "log-summary" });
  }),
};
