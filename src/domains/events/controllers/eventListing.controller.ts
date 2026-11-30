import { Request, Response } from "express";
import { asyncHandler } from "@utils/handlers/async/asyncHandler";
import {
  handleSuccess,
  handleError,
} from "@utils/handlers/response/responseHandler";
import * as eventListingService from "../services/eventListing.service";
import { parseSort } from "@utils/helpers/parse/query/parseSort.helper";
import { parseEventStatus } from "../helpers/parseQuery";
import { parsePageLimit } from "@utils/helpers/parse/query/parsePagination.helper";
import { EventQueryOpts, MyEventsQueryOpts } from "../types/event.query.types";
import { isValidPeriodFilterValue } from "@app-types/controls/filter.types";

const parseLifecycle = (raw: unknown): "active" | "archived" =>
  raw === "archived" ? "archived" : "active";

export const eventListingController = {
  retrieveAllEvents: asyncHandler(async (req: Request, res: Response) => {
    const scope = (req.query.scope as string | undefined) ?? undefined;
    const username = (req.query.username as string | undefined) ?? undefined;

    const { page, limit } = parsePageLimit(req);
    const authUser = req.user?.uid as string | undefined;

    const normalizedScope = (
      scope ?? (authUser ? "my" : "pending")
    ).toLowerCase();

    // parse sort/status using util
    const sort = parseSort(req); // GlobalSorterValue | undefined
    const status = parseEventStatus(req); // EventStatus | undefined

    const opts: EventQueryOpts = {
      sort: sort ?? undefined,
      status: status ?? undefined,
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
          status: status ?? undefined,
          search,
          updatedPeriod,
          isPublished,
          lifecycle: parseLifecycle(req.query.lifecycle),
          canEdit: req.query.canEdit === "true",
        };

        if (username) {
          result = await eventListingService.getEventsByUsernamePaginated(
            username,
            page,
            limit,
            myOpts,
          );
        } else if (authUser) {
          result = await eventListingService.getUserEventsPaginated(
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
          result = await eventListingService.getNotInvolvedEventsPaginated(
            username,
            page,
            limit,
            opts,
          );
        } else {
          result = await eventListingService.getNotInvolvedEventsPaginated(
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
        result = await eventListingService.getAllEventsPaginated(page, limit, opts, authUser);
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
        result = await eventListingService.getPendingEventsPaginated(
          page,
          limit,
          opts,
          authUser,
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
  }),

  // Lista eventos do usuário autenticado (GET /events/me)
  retrieveUserEvents: asyncHandler(async (req: Request, res: Response) => {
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
    const status = parseEventStatus(req);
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

    const opts: MyEventsQueryOpts = {
      sort,
      status,
      search,
      updatedPeriod,
      isPublished,
      lifecycle: parseLifecycle(req.query.lifecycle),
    };

    const result = await eventListingService.getUserEventsPaginated(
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
  }),

  retrieveUserRecentEvents: asyncHandler(
    async (req: Request, res: Response) => {
      const uid = req.user?.uid;
      if (!uid) {
        return handleError({
          res,
          status: 401,
          error: "Autenticação necessária.",
        });
      }

      const limitRaw = Number(req.query.limit);
      const limit = Number.isFinite(limitRaw) && limitRaw > 0 ? limitRaw : 10;

      const events = await eventListingService.getUserRecentEvents(uid, limit);

      return handleSuccess({
        res,
        message: "Eventos recentes do usuário",
        data: events,
        type: "events",
      });
    },
  ),

  // Eventos em andamento do usuário autenticado (GET /events/me/live) — widget global das sidebars
  retrieveUserLiveEvents: asyncHandler(async (req: Request, res: Response) => {
    const uid = req.user?.uid;
    if (!uid) {
      return handleError({ res, status: 401, error: "Autenticação necessária." });
    }

    const events = await eventListingService.getUserLiveEvents(uid);

    return handleSuccess({
      res,
      message: "Eventos em andamento do usuário",
      data: events,
      type: "events",
    });
  }),
  // GET /me/addable?targetUserId= — eventos onde o usuário autenticado pode adicionar/convidar o alvo
  retrieveAddableEvents: asyncHandler(async (req: Request, res: Response) => {
    const uid = req.user?.uid;
    if (!uid) {
      return handleError({ res, status: 401, error: "Autenticação necessária." });
    }

    const targetUserId = typeof req.query.targetUserId === "string" ? req.query.targetUserId : "";
    const search = req.query.search ? String(req.query.search) : undefined;
    const { page, limit } = parsePageLimit(req);

    const result = await eventListingService.getAddableEventsForUser(uid, targetUserId, page, limit, search);

    return handleSuccess({
      res,
      message: "Eventos disponíveis para adicionar o usuário",
      data: result.events,
      type: "events",
      meta: {
        page: result.page,
        limit: result.limit,
        total: result.total,
        totalPages: result.totalPages,
      },
    });
  }),
};
