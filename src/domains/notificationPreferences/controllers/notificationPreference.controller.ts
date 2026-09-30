import { Request, Response } from "express";
import { asyncHandler } from "@utils/handlers/async/asyncHandler";
import { handleSuccess } from "@utils/handlers/response/responseHandler";
import { UnauthorizedError } from "@utils/errors";
import { UpdateNotificationPreferencesDto } from "../dtos/notificationPreference.dto";
import {
  getNotificationPreferencesService,
  updateNotificationPreferencesService,
} from "../services/notificationPreference.service";

export const notificationPreferenceController = {
  get: asyncHandler(async (req: Request, res: Response) => {
    const uid = req.user?.uid;
    if (!uid) throw new UnauthorizedError("Sessão expirada. Faça login novamente.");

    const data = await getNotificationPreferencesService(uid);
    return handleSuccess({ res, message: "Preferências de notificação", data });
  }),

  update: asyncHandler(async (req: Request, res: Response) => {
    const uid = req.user?.uid;
    if (!uid) throw new UnauthorizedError("Sessão expirada. Faça login novamente.");

    const updates = UpdateNotificationPreferencesDto.parse(req.body);
    const data = await updateNotificationPreferencesService(uid, updates);
    return handleSuccess({ res, message: "Preferências de notificação atualizadas.", data });
  }),
};
