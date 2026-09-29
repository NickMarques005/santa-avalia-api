import { Request, Response } from "express";
import { asyncHandler } from "@utils/handlers/async/asyncHandler";
import {
  handleSuccess,
  handleError,
} from "@utils/handlers/response/responseHandler";
import * as eventLifecycleService from "../services/eventLifecycle.service";

export const eventLifecycleController = {
  // Arquiva o evento (reversível). req.event e permissao já verificados pelos middlewares.
  archiveEvent: asyncHandler(async (req: Request, res: Response) => {
    try {
      const eventId = req.event!.id;
      const updated = await eventLifecycleService.archiveEvent(eventId, req.user!.uid);
      return handleSuccess({
        res,
        message: "Evento arquivado",
        data: updated,
        type: "event",
      });
    } catch (error: any) {
      return handleError({
        res,
        status: error.statusCode || 500,
        error: error.message || "Erro ao arquivar evento",
      });
    }
  }),

  // Desarquiva o evento. req.event e permissao já verificados pelos middlewares.
  unarchiveEvent: asyncHandler(async (req: Request, res: Response) => {
    try {
      const eventId = req.event!.id;
      const updated = await eventLifecycleService.unarchiveEvent(eventId, req.user!.uid);
      return handleSuccess({
        res,
        message: "Evento desarquivado",
        data: updated,
        type: "event",
      });
    } catch (error: any) {
      return handleError({
        res,
        status: error.statusCode || 500,
        error: error.message || "Erro ao desarquivar evento",
      });
    }
  }),

  // Publica o evento (RDN 3.5, Fase 6a). req.event e permissao já verificados pelos middlewares.
  publishEvent: asyncHandler(async (req: Request, res: Response) => {
    try {
      const eventId = req.event!.id;
      const updated = await eventLifecycleService.publishEvent(eventId, req.user!.uid);
      return handleSuccess({
        res,
        message: "Evento publicado",
        data: updated,
        type: "event",
      });
    } catch (error: any) {
      return handleError({
        res,
        status: error.statusCode || 500,
        error: error.message || "Erro ao publicar evento",
      });
    }
  }),

  // Despublica o evento livremente (bloqueia se alguma Occurrence já rodou).
  unpublishEvent: asyncHandler(async (req: Request, res: Response) => {
    try {
      const eventId = req.event!.id;
      const updated = await eventLifecycleService.unpublishEvent(eventId, req.user!.uid);
      return handleSuccess({
        res,
        message: "Evento despublicado",
        data: updated,
        type: "event",
      });
    } catch (error: any) {
      return handleError({
        res,
        status: error.statusCode || 500,
        error: error.message || "Erro ao despublicar evento",
      });
    }
  }),

  // Despublica ignorando a checagem de Occurrences em andamento/concluídas — organizer/admin.
  emergencyUnpublishEvent: asyncHandler(async (req: Request, res: Response) => {
    try {
      const eventId = req.event!.id;
      const updated = await eventLifecycleService.emergencyUnpublishEvent(eventId, req.user!.uid);
      return handleSuccess({
        res,
        message: "Evento despublicado via override de emergência",
        data: updated,
        type: "event",
      });
    } catch (error: any) {
      return handleError({
        res,
        status: error.statusCode || 500,
        error: error.message || "Erro ao despublicar evento",
      });
    }
  }),

  // Duplica a estrutura administrativa do evento (info + settings + disciplinas).
  duplicateEvent: asyncHandler(async (req: Request, res: Response) => {
    try {
      const eventId = req.event!.id;
      const created = await eventLifecycleService.duplicateEvent(eventId, req.user!.uid);
      return handleSuccess({
        res,
        status: 201,
        message: "Evento duplicado",
        data: created,
        type: "event",
      });
    } catch (error: any) {
      return handleError({
        res,
        status: error.statusCode || 500,
        error: error.message || "Erro ao duplicar evento",
      });
    }
  }),

  // Soft delete do evento. req.event e permissao já verificados pelos middlewares.
  deleteEvent: asyncHandler(async (req: Request, res: Response) => {
    try {
      const eventId = req.event!.id;
      const userId = req.user!.uid;
      await eventLifecycleService.deleteEvent(eventId, userId);
      return handleSuccess({
        res,
        message: "Evento removido",
        data: null,
        type: "event",
      });
    } catch (error: any) {
      return handleError({
        res,
        status: error.statusCode || 500,
        error: error.message || "Erro ao remover evento",
      });
    }
  }),
};
