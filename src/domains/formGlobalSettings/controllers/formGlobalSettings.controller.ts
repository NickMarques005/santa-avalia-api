import { Request, Response } from "express";
import { asyncHandler } from "@utils/handlers/async/asyncHandler";
import { handleSuccess } from "@utils/handlers/response/responseHandler";
import { UnauthorizedError } from "@utils/errors";
import { UpdateFormGlobalSettingsDto } from "../dtos/formGlobalSettings.dto";
import {
  getFormGlobalSettingsService,
  updateFormGlobalSettingsService,
} from "../services/formGlobalSettings.service";

export const formGlobalSettingsController = {
  get: asyncHandler(async (req: Request, res: Response) => {
    const uid = req.user?.uid;
    if (!uid) throw new UnauthorizedError("Sessão expirada. Faça login novamente.");

    const data = await getFormGlobalSettingsService(uid);
    return handleSuccess({ res, message: "Configurações globais do form builder", data });
  }),

  update: asyncHandler(async (req: Request, res: Response) => {
    const uid = req.user?.uid;
    if (!uid) throw new UnauthorizedError("Sessão expirada. Faça login novamente.");

    const updates = UpdateFormGlobalSettingsDto.parse(req.body);
    const data = await updateFormGlobalSettingsService(uid, updates);
    return handleSuccess({ res, message: "Configurações globais atualizadas.", data });
  }),
};
