import { Request, Response } from "express";
import { asyncHandler } from "@utils/handlers/async/asyncHandler";
import { handleSuccess } from "@utils/handlers/response/responseHandler";
import { CreateAppActivityAnnouncementDto } from "../dtos/appActivity.dto";
import { recordAppActivity } from "../services/appActivity.service";

/**
 * Único produtor de AppActivity hoje — anúncio manual de admin (manutenção,
 * atualização, aviso geral). Broadcast: visível a qualquer usuário
 * autenticado via GET /activities/mine, sem `eventId`.
 */
export const appActivityController = {
  createAnnouncement: asyncHandler(async (req: Request, res: Response) => {
    const dto = CreateAppActivityAnnouncementDto.parse(req.body);
    const created = await recordAppActivity({
      kind: dto.kind,
      message: dto.message,
      entity: { type: "system", label: dto.label },
    });
    return handleSuccess({ res, status: 201, message: "Anúncio publicado", data: created, type: "app-activity" });
  }),
};
