import { Request, Response } from "express";
import { asyncHandler } from "@utils/handlers/async/asyncHandler";
import {
  handleSuccess,
  handleError,
} from "@utils/handlers/response/responseHandler";
import * as eventSettingsService from "../services/eventSettings.service";
import { UpdateEventSettingsDto } from "../dtos/eventSettings.dto";

export const eventSettingsController = {
  // Atualiza configuracoes do evento com deep merge. req.event e permissao ja verificados.
  // Parse fora do try: mesmo padrão de eventCore updateEventInfo — ZodError
  // deve propagar para o errorManagementMiddleware (400), não virar 500 aqui.
  updateEventSettings: asyncHandler(async (req: Request, res: Response) => {
    const dto = UpdateEventSettingsDto.parse(req.body);
    try {
      const eventId = req.event!.id;
      const updated = await eventSettingsService.updateEventSettings(
        eventId,
        dto,
        req.user!.uid,
      );
      return handleSuccess({
        res,
        message: "Configurações atualizadas",
        data: updated,
        type: "event",
      });
    } catch (error: any) {
      return handleError({
        res,
        status: error.statusCode || 500,
        error: error.message || "Erro ao atualizar configurações",
      });
    }
  }),
};
