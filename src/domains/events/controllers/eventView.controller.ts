import { Request, Response } from "express";
import { asyncHandler } from "@utils/handlers/async/asyncHandler";
import {
  handleSuccess,
  handleError,
} from "@utils/handlers/response/responseHandler";
import { parsePageLimit } from "@utils/helpers/parse/query/parsePagination.helper";
import * as eventViewService from "../services/eventView.service";
import {
  EVENT_VIEW_PAGED_RESOURCE_TYPES,
  EventViewPagedResourceType,
} from "../dtos/eventView.dto";
import { VIEW_RESOURCE_MAX_PAGE_SIZE } from "../helpers/eventViewResources.helper";

/**
 * Porta de entrada comum às rotas de visão do evento: exige login e, em evento
 * privado, que o solicitante seja membro. Responde o erro e devolve `null`
 * quando barra; senão devolve o `uid`.
 */
const authorizeEventView = (req: Request, res: Response): string | null => {
  const uid = req.user?.uid;
  if (!uid) {
    handleError({ res, status: 401, error: "Autenticação necessária." });
    return null;
  }

  const event = req.event!;
  const visibility = (event as any).settings?.visibility as string | undefined;

  if (visibility === "private") {
    const isMember = event.members?.some((m) => m.uid === uid);
    if (!isMember) {
      handleError({
        res,
        status: 403,
        error: "Acesso restrito a membros do evento.",
      });
      return null;
    }
  }

  return uid;
};

export const eventViewController = {
  // GET /:id/view — visão do evento com recursos compactos
  retrieveEventView: asyncHandler(async (req: Request, res: Response) => {
    const uid = authorizeEventView(req, res);
    if (!uid) return;

    const data = await eventViewService.getEventView(req.event!, uid);
    return handleSuccess({
      res,
      message: "Visualização do evento",
      data,
      type: "event",
    });
  }),

  // GET /:id/view/resources/:type?page=&limit= — "ver todos" de um recurso do resumo, paginado
  retrieveEventViewResources: asyncHandler(async (req: Request, res: Response) => {
    const type = req.params.type as EventViewPagedResourceType;
    if (!EVENT_VIEW_PAGED_RESOURCE_TYPES.includes(type)) {
      return handleError({
        res,
        status: 400,
        error: `Tipo de recurso inválido. Use: ${EVENT_VIEW_PAGED_RESOURCE_TYPES.join(", ")}.`,
      });
    }

    const uid = authorizeEventView(req, res);
    if (!uid) return;

    const parsed = parsePageLimit(req);
    const paging = { page: parsed.page, limit: Math.min(parsed.limit, VIEW_RESOURCE_MAX_PAGE_SIZE) };

    const { items, ...meta } = await eventViewService.getEventViewResourcePage(
      req.event!,
      uid,
      type,
      paging,
    );
    return handleSuccess({
      res,
      message: "Recursos do evento listados",
      data: items,
      meta,
      type: "event-view-resources",
    });
  }),
};
