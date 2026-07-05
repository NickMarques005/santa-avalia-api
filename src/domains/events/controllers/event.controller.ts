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
import {
  CreateEventDto,
  CreateEventResponse,
  UpdateEventInfoDto,
  UpdateEventSettingsDto,
} from "../dtos/event.dto";
import { AvailableEventsQueryOpts, EventQueryOpts, MyEventsQueryOpts } from "../types/event.query.types";
import { isValidPeriodFilterValue } from "@app-types/controls/filter.types";

export const eventController = {
  // Cria evento usando o DTO validado pelo Zod. O criador vira organizer automaticamente.
  createEvent: asyncHandler(async (req: Request, res: Response) => {
    try {
      const userId = req.user?.uid;
      if (!userId) {
        return handleError({
          res,
          status: 401,
          error: "Autenticação necessária.",
        });
      }
      const dto = CreateEventDto.parse(req.body);
      const created = await eventService.createEvent(userId, dto);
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
  updateEventInfo: asyncHandler(async (req: Request, res: Response) => {
    try {
      const dto = UpdateEventInfoDto.parse(req.body);
      const eventId = req.event!.id;
      const updated = await eventService.updateEventInfo(eventId, dto);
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
      const updated = await eventService.modifyEvent(id, updates);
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

  // Soft delete do evento. req.event e permissao já verificados pelos middlewares.
  deleteEvent: asyncHandler(async (req: Request, res: Response) => {
    try {
      const eventId = req.event!.id;
      const userId = req.user!.uid;
      await eventService.deleteEvent(eventId, userId);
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

      const opts: EventQueryOpts = {
        sort: sort ?? undefined,
        statuses: statuses ?? undefined,
      };

      let result;

      switch (normalizedScope) {
        case "my": {
          const search = req.query.search ? String(req.query.search) : undefined;
          const updatedPeriodRaw = req.query.updatedPeriod;
          const updatedPeriod = isValidPeriodFilterValue(updatedPeriodRaw)
            ? updatedPeriodRaw
            : undefined;
          const isPublishedRaw = req.query.isPublished;
          const isPublished =
            isPublishedRaw === "true"
              ? true
              : isPublishedRaw === "false"
                ? false
                : undefined;

          const myOpts: MyEventsQueryOpts = {
            sort: sort ?? undefined,
            statuses: statuses ?? undefined,
            search,
            updatedPeriod,
            isPublished,
          };

          if (username) {
            result = await eventService.getEventsByUsernamePaginated(
              username,
              page,
              limit,
              myOpts,
            );
          } else if (authUser) {
            result = await eventService.getUserEventsPaginated(
              authUser,
              page,
              limit,
              myOpts,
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
              counts: result.counts,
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
              opts,
            );
          } else {
            result = await eventService.getNotInvolvedEventsPaginated(
              authUser,
              page,
              limit,
              opts,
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
            opts,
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

  // Retorna o evento já carregado pelo loadEvent. Verifica visibilidade para eventos privados/unlisted.
  retrieveEventById: asyncHandler(async (req: Request, res: Response) => {
    try {
      const event = req.event!;
      const visibility = (event as any).settings?.visibility as
        | string
        | undefined;

      if (visibility === "private" || visibility === "unlisted") {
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

  // Atualiza configuracoes do evento com deep merge. req.event e permissao ja verificados.
  updateEventSettings: asyncHandler(async (req: Request, res: Response) => {
    try {
      const dto = UpdateEventSettingsDto.parse(req.body);
      const eventId = req.event!.id;
      const updated = await eventService.updateEventSettings(eventId, dto);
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

      const events = await eventService.getUserEventsCalendar(uid, dateFromNorm, dateToNorm, isPublished);

      return handleSuccess({
        res,
        message: "Eventos do calendário",
        data: events,
        type: "events",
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

      const result = await eventService.getUserEventsAwaitingDate(uid);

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

  // Lista eventos do usuário autenticado (GET /events/me)
  retrieveUserEvents: asyncHandler(async (req: Request, res: Response) => {
    try {
      const uid = req.user?.uid;
      if (!uid) {
        return handleError({
          res,
          status: 401,
          error: "Autenticação necessária.",
        });
      }
      const { page, limit } = parsePageLimit(req);
      const sort = parseSort(req);
      const statuses = parseEventStatuses(req);
      const search = req.query.search ? String(req.query.search) : undefined;
      const updatedPeriodRaw = req.query.updatedPeriod;
      const updatedPeriod = isValidPeriodFilterValue(updatedPeriodRaw)
        ? updatedPeriodRaw
        : undefined;
      const isPublishedRaw = req.query.isPublished;
      const isPublished =
        isPublishedRaw === "true"
          ? true
          : isPublishedRaw === "false"
            ? false
            : undefined;

      const opts: MyEventsQueryOpts = { sort, statuses, search, updatedPeriod, isPublished };

      const result = await eventService.getUserEventsPaginated(
        uid,
        page,
        limit,
        opts,
      );
      return handleSuccess({
        res,
        message: "Meus eventos",
        data: result.events,
        type: "events",
        meta: {
          page: result.page,
          limit: result.limit ?? limit,
          total: result.total,
          totalPages: result.totalPages,
          counts: result.counts,
        },
      });
    } catch (error: any) {
      return handleError({
        res,
        status: error.statusCode || 500,
        error: error.message || "Erro ao listar eventos",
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

  retrieveUserRecentEvents: asyncHandler(
    async (req: Request, res: Response) => {
      try {
        const uid = req.user?.uid;
        if (!uid) {
          return handleError({
            res,
            status: 401,
            error: "Autenticação necessária.",
          });
        }

        const limitRaw = Number(req.query.limit);
        const limit = Number.isFinite(limitRaw) && limitRaw > 0 ? limitRaw : 20;

        const events = await eventService.getUserRecentEvents(uid, limit);

        return handleSuccess({
          res,
          message: "Eventos recentes do usuário",
          data: events,
          type: "events",
        });
      } catch (error: any) {
        const status = error.statusCode || 500;
        return handleError({
          res,
          status,
          error: error.message || "Erro ao buscar eventos recentes",
        });
      }
    },
  ),

  // GET /:id/members — lista membros populados pelo loadEvent
  listMembers: asyncHandler(async (req: Request, res: Response) => {
    try {
      const members = eventService.listMembers(req.event!);
      return handleSuccess({
        res,
        message: "Membros do evento",
        data: members,
        type: "members",
      });
    } catch (error: any) {
      return handleError({
        res,
        status: error.statusCode || 500,
        error: error.message || "Erro ao listar membros",
      });
    }
  }),

  // DELETE /:id/members/:userId — remove membro (requer organizer)
  removeMember: asyncHandler(async (req: Request, res: Response) => {
    try {
      const targetUserId = req.params.userId;
      const updated = await eventService.removeMember(req.event!, targetUserId);
      return handleSuccess({
        res,
        message: "Membro removido",
        data: updated,
        type: "event",
      });
    } catch (error: any) {
      return handleError({
        res,
        status: error.statusCode || 500,
        error: error.message || "Erro ao remover membro",
      });
    }
  }),

  // POST /:id/organizers/:userId — promove membro a organizer
  setOrganizer: asyncHandler(async (req: Request, res: Response) => {
    try {
      const targetUserId = req.params.userId;
      const updated = await eventService.setOrganizer(req.event!, targetUserId);
      return handleSuccess({
        res,
        message: "Organizador adicionado",
        data: updated,
        type: "event",
      });
    } catch (error: any) {
      return handleError({
        res,
        status: error.statusCode || 500,
        error: error.message || "Erro ao promover organizador",
      });
    }
  }),

  // DELETE /:id/organizers/:userId — remove role de organizer
  removeOrganizer: asyncHandler(async (req: Request, res: Response) => {
    try {
      const targetUserId = req.params.userId;
      const updated = await eventService.removeOrganizer(
        req.event!,
        targetUserId,
      );
      return handleSuccess({
        res,
        message: "Organizador removido",
        data: updated,
        type: "event",
      });
    } catch (error: any) {
      return handleError({
        res,
        status: error.statusCode || 500,
        error: error.message || "Erro ao remover organizador",
      });
    }
  }),

  // DELETE /:id/leave — usuário sai do evento
  leaveEvent: asyncHandler(async (req: Request, res: Response) => {
    try {
      const result = await eventService.leaveEvent(req.event!, req.user!.uid);
      return handleSuccess({
        res,
        message: "Você saiu do evento",
        data: result,
        type: "event",
      });
    } catch (error: any) {
      return handleError({
        res,
        status: error.statusCode || 500,
        error: error.message || "Erro ao sair do evento",
      });
    }
  }),

  // GET /view/:slug — visão pública do evento com recursos compactos
  retrieveEventView: asyncHandler(async (req: Request, res: Response) => {
    try {
      const uid = req.user?.uid;
      if (!uid) {
        return handleError({
          res,
          status: 401,
          error: "Autenticação necessária.",
        });
      }
      const slug = String(req.params.slug);
      const data = await eventService.getEventView(slug, uid);
      return handleSuccess({
        res,
        message: "Visualização do evento",
        data,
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

  // PATCH /:id/featured — inverte isFeatured do evento (apenas admin)
  toggleEventFeatured: asyncHandler(async (req: Request, res: Response) => {
    try {
      const eventId = req.event!.id;
      const result = await eventService.toggleEventFeatured(eventId);
      return handleSuccess({
        res,
        message: "Destaque do evento atualizado",
        data: result,
        type: "event",
      });
    } catch (error: any) {
      return handleError({
        res,
        status: error.statusCode || 500,
        error: error.message || "Erro ao atualizar destaque do evento",
      });
    }
  }),

  // GET /featured — lista eventos em destaque (paginado, público-authenticated)
  retrieveFeaturedEvents: asyncHandler(async (req: Request, res: Response) => {
    try {
      const uid = req.user?.uid;
      if (!uid) {
        return handleError({
          res,
          status: 401,
          error: "Autenticação necessária.",
        });
      }
      const { page, limit } = parsePageLimit(req);
      const result = await eventService.getFeaturedEventsPaginated(
        uid,
        page,
        limit,
      );
      return handleSuccess({
        res,
        message: "Eventos em destaque",
        data: result.events,
        type: "events",
        meta: {
          page: result.page,
          limit: result.limit,
          total: result.total,
          totalPages: result.totalPages,
        },
      });
    } catch (error: any) {
      return handleError({
        res,
        status: error.statusCode || 500,
        error: error.message || "Erro ao listar eventos em destaque",
      });
    }
  }),

  // GET /available/highlights — stats globais de eventos (in_progress e startingSoon), independente dos filtros de listagem
  retrieveAvailableEventsHighlights: asyncHandler(async (req: Request, res: Response) => {
    try {
      const uid = req.user?.uid;
      if (!uid) {
        return handleError({ res, status: 401, error: "Autenticação necessária." });
      }
      const data = await eventService.getAvailableEventsHighlights(uid);
      return handleSuccess({
        res,
        message: "Highlights de eventos disponíveis",
        data,
        type: "event_highlights",
      });
    } catch (error: any) {
      return handleError({
        res,
        status: error.statusCode || 500,
        error: error.message || "Erro ao buscar highlights de eventos",
      });
    }
  }),

  // GET /available — todos os eventos públicos do app com filtros, busca e paginação
  retrieveAvailableEvents: asyncHandler(async (req: Request, res: Response) => {
    try {
      const uid = req.user?.uid;
      if (!uid) {
        return handleError({
          res,
          status: 401,
          error: "Autenticação necessária.",
        });
      }

      const { page, limit: rawLimit } = parsePageLimit(req);
      const limit = rawLimit > 0 ? rawLimit : 20;
      const sort = parseSort(req);
      const statuses = parseEventStatuses(req);
      const search = req.query.search ? String(req.query.search) : undefined;

      const isPublishedRaw = req.query.isPublished;
      const isPublished =
        isPublishedRaw === "true"
          ? true
          : isPublishedRaw === "false"
            ? false
            : undefined;

      const periodRaw = req.query.period;
      const period = isValidPeriodFilterValue(periodRaw) ? periodRaw : undefined;

      const updatedPeriodRaw = req.query.updatedPeriod;
      const updatedPeriod = isValidPeriodFilterValue(updatedPeriodRaw) ? updatedPeriodRaw : undefined;

      const opts: AvailableEventsQueryOpts = {
        sort,
        statuses,
        search,
        isPublished,
        period,
        updatedPeriod,
      };

      const result = await eventService.getAvailableEventsPaginated(
        uid,
        page,
        limit,
        opts,
      );
      return handleSuccess({
        res,
        message: "Eventos disponíveis",
        data: result.events,
        type: "events",
        meta: {
          page: result.page,
          limit: result.limit,
          total: result.total,
          totalPages: result.totalPages,
          counts: result.counts,
        },
      });
    } catch (error: any) {
      return handleError({
        res,
        status: error.statusCode || 500,
        error: error.message || "Erro ao listar eventos disponíveis",
      });
    }
  }),
};
