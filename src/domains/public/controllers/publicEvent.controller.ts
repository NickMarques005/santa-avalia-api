import { Request, Response } from "express";
import { asyncHandler } from "@utils/handlers/async/asyncHandler";
import { handleSuccess } from "@utils/handlers/response/responseHandler";
import {
  ListPublicEventCollaboratorsQueryDto,
  ListPublicEventDisciplinesQueryDto,
  ListPublicEventOptionsQueryDto,
  ListPublicEventsQueryDto,
} from "../dtos/publicEvent.dto";
import { PublicSlugParamDto } from "../dtos/publicShared.dto";
import { resolvePublicViewer } from "../helpers/publicViewer.helper";
import * as publicEventService from "../services/publicEvent.service";

/** Controllers públicos: só parse (Zod) + delegate + resposta. Regras de acesso vivem no service. */
export const publicEventController = {
  // GET /public/events — lista paginada (busca, status, ordenação)
  listEvents: asyncHandler(async (req: Request, res: Response) => {
    const query = ListPublicEventsQueryDto.parse(req.query);
    const { items, ...meta } = await publicEventService.listPublicEventsService(
      query,
      resolvePublicViewer(req),
    );
    return handleSuccess({ res, data: items, meta, type: "public-events" });
  }),

  // GET /public/events/landing — hero + próximos + recentes numa chamada
  getLanding: asyncHandler(async (req: Request, res: Response) => {
    const landing = await publicEventService.getPublicEventsLandingService(resolvePublicViewer(req));
    return handleSuccess({ res, data: landing, type: "public-events-landing" });
  }),

  // GET /public/events/live — eventos em andamento + prévia de projetos (botão do header)
  getLive: asyncHandler(async (req: Request, res: Response) => {
    const events = await publicEventService.listPublicLiveEventsService(resolvePublicViewer(req));
    return handleSuccess({ res, data: events, type: "public-live-events" });
  }),

  // GET /public/events/options — opções do combobox de eventos (filtro de projetos)
  listOptions: asyncHandler(async (req: Request, res: Response) => {
    const query = ListPublicEventOptionsQueryDto.parse(req.query);
    const { items, ...meta } = await publicEventService.listPublicEventOptionsService(
      query,
      resolvePublicViewer(req),
    );
    return handleSuccess({ res, data: items, meta, type: "public-event-options" });
  }),

  // GET /public/events/:slug — detalhe (aceita slug antigo; `canonicalSlug` indica o vigente)
  getEvent: asyncHandler(async (req: Request, res: Response) => {
    const { slug } = PublicSlugParamDto.parse(req.params);
    const event = await publicEventService.getPublicEventBySlugService(slug, resolvePublicViewer(req));
    return handleSuccess({ res, data: event, type: "public-event" });
  }),

  // GET /public/events/:slug/collaborators — organizadores e membros (vazio se o evento escondeu os membros)
  listCollaborators: asyncHandler(async (req: Request, res: Response) => {
    const { slug } = PublicSlugParamDto.parse(req.params);
    const query = ListPublicEventCollaboratorsQueryDto.parse(req.query);
    const { items, ...meta } = await publicEventService.listPublicEventCollaboratorsService(
      slug,
      query,
      resolvePublicViewer(req),
    );
    return handleSuccess({ res, data: items, meta, type: "public-event-collaborators" });
  }),

  // GET /public/events/:slug/disciplines
  listDisciplines: asyncHandler(async (req: Request, res: Response) => {
    const { slug } = PublicSlugParamDto.parse(req.params);
    const query = ListPublicEventDisciplinesQueryDto.parse(req.query);
    const { items, ...meta } = await publicEventService.listPublicEventDisciplinesService(
      slug,
      query,
      resolvePublicViewer(req),
    );
    return handleSuccess({ res, data: items, meta, type: "public-event-disciplines" });
  }),
};
