import { Request, Response } from "express";
import { asyncHandler } from "@utils/handlers/async/asyncHandler";
import {
  handleSuccess,
  handleError,
} from "@utils/handlers/response/responseHandler";
import * as eventCoreService from "../services/eventCore.service";
import {
  CreateEventDto,
  CreateEventResponse,
  UpdateEventInfoDto,
} from "../dtos/eventCore.dto";

export const eventCoreController = {
  // Cria evento usando o DTO validado pelo Zod. O criador vira organizer automaticamente.
  // Parse fora do try: ZodError deve propagar para o errorManagementMiddleware
  // (400 com mensagens por campo), não virar 500 genérico no catch abaixo.
  createEvent: asyncHandler(async (req: Request, res: Response) => {
    const userId = req.user?.uid;
    if (!userId) {
      return handleError({
        res,
        status: 401,
        error: "Autenticação necessária.",
      });
    }
    const dto = CreateEventDto.parse(req.body);
    try {
      const created = await eventCoreService.createEvent(userId, dto);
      const response: CreateEventResponse = {
        id: created.id,
        name: created.name,
        slug: created.slug!,
      };
      return handleSuccess({
        res,
        status: 201,
        message: "Evento criado",
        data: response,
        type: "event",
      });
    } catch (error: any) {
      return handleError({
        res,
        status: error.statusCode || 500,
        error: error.message || "Erro ao criar evento",
      });
    }
  }),

  // Atualiza informacoes basicas do evento. req.event já populado pelo loadEvent.
  // Parse fora do try: ZodError deve propagar para o errorManagementMiddleware
  // (400 com mensagens por campo), não virar 500 genérico no catch abaixo.
  updateEventInfo: asyncHandler(async (req: Request, res: Response) => {
    const dto = UpdateEventInfoDto.parse(req.body);
    try {
      const eventId = req.event!.id;
      const updated = await eventCoreService.updateEventInfo(
        eventId,
        dto,
        req.user!.uid,
      );
      return handleSuccess({
        res,
        message: "Evento atualizado",
        data: updated,
        type: "event",
      });
    } catch (error: any) {
      return handleError({
        res,
        status: error.statusCode || 500,
        error: error.message || "Erro ao atualizar evento",
      });
    }
  }),

  // Mantido para compatibilidade com PUT /:id legado
  updateEvent: asyncHandler(async (req: Request, res: Response) => {
    try {
      const id = req.params.id;
      const updates = req.body;
      const updated = await eventCoreService.modifyEvent(id, updates);
      return handleSuccess({
        res,
        message: "Evento atualizado",
        data: updated,
        type: "event",
      });
    } catch (error: any) {
      return handleError({
        res,
        status: error.statusCode || 500,
        error: error.message || "Erro ao atualizar evento",
      });
    }
  }),

  // Retorna o evento já carregado pelo loadEvent. "private" é a única
  // visibilidade que bloqueia acesso direto por id — "unlisted" só fica de
  // fora de listagem/busca, mas é acessível por quem já tem o id.
  retrieveEventById: asyncHandler(async (req: Request, res: Response) => {
    try {
      const event = req.event!;
      const visibility = (event as any).settings?.visibility as
        | string
        | undefined;

      if (visibility === "private") {
        const uid = req.user?.uid;
        if (!uid) {
          return handleError({
            res,
            status: 403,
            error: "Acesso restrito a membros do evento.",
          });
        }
        const isMember = event.members?.some((m) => m.uid === uid);
        if (!isMember) {
          return handleError({
            res,
            status: 403,
            error: "Acesso restrito a membros do evento.",
          });
        }
      }

      return handleSuccess({
        res,
        message: "Evento encontrado",
        data: event,
        type: "event",
      });
    } catch (error: any) {
      return handleError({
        res,
        status: error.statusCode || 500,
        error: error.message || "Erro ao buscar evento",
      });
    }
  }),

};
