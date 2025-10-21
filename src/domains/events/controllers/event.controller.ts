import { Request, Response } from "express";
import { asyncHandler } from "@utils/handlers/async/asyncHandler";
import {
  handleSuccess,
  handleError,
} from "@utils/handlers/response/responseHandler";
import * as eventService from "../services/event.service";
import { parseSort } from "@utils/helpers/parse/query/parseSort.helper";
import { parseEventStatuses } from "../helpers/parseQuery";
import { parsePageLimit } from "@utils/helpers/parse/query/parsePagination.helper";
import { AcademicEvent } from "@app-types/features/event/event.types";

export const eventController = {
  createEvent: asyncHandler(async (req: Request, res: Response) => {
    try {
      const organizerId = req.user?.uid;
      const payload: Partial<AcademicEvent> & {
        organizerId: string;
      } = {
        ...req.body,
        organizerId,
      };

      const created = await eventService.createNewEvent(payload);
      return handleSuccess({
        res,
        status: 201,
        message: "Evento criado",
        data: created,
        type: "event",
      });
    } catch (error: any) {
      const status = error.statusCode || 500;
      return handleError({
        res,
        status,
        error: error.message || "Erro ao criar evento",
      });
    }
  }),

  updateEvent: asyncHandler(async (req: Request, res: Response) => {
    try {
      const id = req.params.id;
      const updates = req.body;
      const updated = await eventService.modifyEvent(id, updates);

      return handleSuccess({
        res,
        message: "Evento atualizado",
        data: updated,
        type: "event",
      });
    } catch (error: any) {
      const status = error.statusCode || 500;
      return handleError({
        res,
        status,
        error: error.message || "Erro ao atualizar evento",
      });
    }
  }),

  deleteEvent: asyncHandler(async (req: Request, res: Response) => {
    try {
      const id = req.params.id;
      const deleted = await eventService.removeEvent(id);

      return handleSuccess({
        res,
        message: "Evento deletado",
        data: deleted,
        type: "event",
      });
    } catch (error: any) {
      const status = error.statusCode || 500;
      return handleError({
        res,
        status,
        error: error.message || "Erro ao deletar evento",
      });
    }
  }),

  retrieveAllEvents: asyncHandler(async (req: Request, res: Response) => {
    try {
      const scope = (req.query.scope as string | undefined) ?? undefined;
      const username = (req.query.username as string | undefined) ?? undefined;

      const { page, limit } = parsePageLimit(req);
      const authUser = req.user?.uid as string | undefined;

      const normalizedScope = (
        scope ?? (authUser ? "my" : "pending")
      ).toLowerCase();

      // parse sort/status using util
      const sort = parseSort(req); // GlobalSorterValue | undefined
      const statuses = parseEventStatuses(req); // EventStatus[] | undefined

      const opts = {
        sort: sort ?? undefined,
        status: statuses ?? undefined,
      };

      let result;

      switch (normalizedScope) {
        case "my": {
          if (username) {
            result = await eventService.getEventsByUsernamePaginated(
              username,
              page,
              limit,
              opts
            );
          } else if (authUser) {
            result = await eventService.getUserEventsPaginated(
              authUser,
              page,
              limit,
              opts
            );
          } else {
            return handleError({
              res,
              status: 401,
              error: "Autenticação necessária para buscar eventos do usuário.",
            });
          }

          return handleSuccess({
            res,
            message: "Eventos do usuário",
            data: result.events,
            type: "events",
            meta: {
              page: result.page,
              limit: result.limit ?? limit,
              total: result.total,
              totalPages: result.totalPages,
            },
          });
        }

        case "not-involved": {
          if (!authUser) {
            return handleError({
              res,
              status: 401,
              error:
                "Autenticação necessária para buscar eventos não envolvidos.",
            });
          }
          if (username) {
            result = await eventService.getNotInvolvedEventsPaginated(
              username,
              page,
              limit,
              opts
            );
          } else {
            result = await eventService.getNotInvolvedEventsPaginated(
              authUser,
              page,
              limit,
              opts
            );
          }

          return handleSuccess({
            res,
            message: "Eventos nos quais o usuário não está envolvido",
            data: result.events,
            type: "events",
            meta: {
              page: result.page,
              limit: result.limit ?? limit,
              total: result.total,
              totalPages: result.totalPages,
            },
          });
        }

        case "all": {
          result = await eventService.getAllEventsPaginated(page, limit, opts);
          return handleSuccess({
            res,
            message: "Todos os eventos",
            data: result.events,
            type: "events",
            meta: {
              page: result.page,
              limit: result.limit ?? limit,
              total: result.total,
              totalPages: result.totalPages,
            },
          });
        }

        case "pending":
        default: {
          result = await eventService.getPendingEventsPaginated(
            page,
            limit,
            opts
          );
          return handleSuccess({
            res,
            message: "Eventos pendentes",
            data: result.events,
            type: "events",
            meta: {
              page: result.page,
              limit: result.limit ?? limit,
              total: result.total,
              totalPages: result.totalPages,
            },
          });
        }
      }
    } catch (error: any) {
      const status = error.statusCode || 500;
      return handleError({
        res,
        status,
        error: error.message || "Erro ao listar eventos",
      });
    }
  }),

  retrieveEventById: asyncHandler(async (req: Request, res: Response) => {
    try {
      const id = req.params.id;
      const event = await eventService.getEventById(id);

      return handleSuccess({
        res,
        message: "Evento encontrado",
        data: event,
        type: "event",
      });
    } catch (error: any) {
      const status = error.statusCode || 500;
      return handleError({
        res,
        status,
        error: error.message || "Erro ao buscar evento",
      });
    }
  }),

  retrieveEventBySlug: asyncHandler(async (req: Request, res: Response) => {
    try {
      const slug = String(req.params.slug);
      const event = await eventService.getEventBySlug(slug);

      return handleSuccess({
        res,
        message: "Evento encontrado",
        data: event,
        type: "event",
      });
    } catch (error: any) {
      const status = error.statusCode || 500;
      return handleError({
        res,
        status,
        error: error.message || "Erro ao buscar evento",
      });
    }
  }),
};
