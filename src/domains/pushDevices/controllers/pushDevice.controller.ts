import { Request, Response } from "express";
import { asyncHandler } from "@utils/handlers/async/asyncHandler";
import { handleSuccess } from "@utils/handlers/response/responseHandler";
import { UnauthorizedError } from "@utils/errors";
import { RegisterPushDeviceDto } from "../dtos/pushDevice.dto";
import {
  listPushDevicesService,
  registerPushDeviceService,
  removePushDeviceByTokenService,
  removePushDeviceService,
  sendTestPushService,
} from "../services/pushDevice.service";

const requireUid = (req: Request) => {
  const uid = req.user?.uid;
  if (!uid) throw new UnauthorizedError("Sessão expirada. Faça login novamente.");
  return uid;
};

export const pushDeviceController = {
  register: asyncHandler(async (req: Request, res: Response) => {
    const { token } = RegisterPushDeviceDto.parse(req.body);
    const data = await registerPushDeviceService(requireUid(req), token, req.get("user-agent") ?? "");
    return handleSuccess({ res, status: 201, message: "Dispositivo registrado para notificações.", data });
  }),

  list: asyncHandler(async (req: Request, res: Response) => {
    const data = await listPushDevicesService(requireUid(req));
    return handleSuccess({ res, message: "Dispositivos com notificações ativas.", data });
  }),

  remove: asyncHandler(async (req: Request, res: Response) => {
    await removePushDeviceService(requireUid(req), String(req.params.id));
    return handleSuccess({ res, message: "Dispositivo removido." });
  }),

  // POST porque o token não deve ir na URL (fica em logs/histórico).
  removeByToken: asyncHandler(async (req: Request, res: Response) => {
    const { token } = RegisterPushDeviceDto.parse(req.body);
    await removePushDeviceByTokenService(requireUid(req), token);
    return handleSuccess({ res, message: "Dispositivo removido." });
  }),

  sendTest: asyncHandler(async (req: Request, res: Response) => {
    const data = await sendTestPushService(requireUid(req));
    return handleSuccess({ res, message: "Notificação de teste enviada.", data });
  }),
};
