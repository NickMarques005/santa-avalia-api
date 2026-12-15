import { Request, Response } from "express";
import { asyncHandler } from "@utils/handlers/async/asyncHandler";
import { handleSuccess } from "@utils/handlers/response/responseHandler";
import {
  ListPublicEventProjectsQueryDto,
  ListPublicProjectsQueryDto,

} from "../dtos/publicProject.dto";
import { PublicSlugParamDto } from "../dtos/publicShared.dto";
import { resolvePublicViewer } from "../helpers/publicViewer.helper";
import * as publicProjectService from "../services/publicProject.service";

/** Controllers públicos: só parse (Zod) + delegate + resposta. Regras de acesso vivem no service. */
export const publicProjectController = {
  // GET /public/projects — lista paginada (busca, filtro por eventos, ordenação)
  listProjects: asyncHandler(async (req: Request, res: Response) => {
    const query = ListPublicProjectsQueryDto.parse(req.query);
    const { items, ...meta } = await publicProjectService.listPublicProjectsService(
      query,
      resolvePublicViewer(req),
    );
    return handleSuccess({ res, data: items, meta, type: "public-projects" });
  }),

  // GET /public/events/:slug/projects — aba "Projetos" do evento
  listEventProjects: asyncHandler(async (req: Request, res: Response) => {
    const { slug } = PublicSlugParamDto.parse(req.params);
    const query = ListPublicEventProjectsQueryDto.parse(req.query);
    const { items, ...meta } = await publicProjectService.listPublicEventProjectsService(
      slug,
      query,
      resolvePublicViewer(req),
    );
    return handleSuccess({ res, data: items, meta, type: "public-event-projects" });
  }),

  // GET /public/projects/awards — premiados por evento com resultados publicados nos últimos 3 meses
  getAwards: asyncHandler(async (req: Request, res: Response) => {
    const data = await publicProjectService.getPublicProjectAwardsService(resolvePublicViewer(req));
    return handleSuccess({ res, data, type: "public-project-awards" });
  }),

  // GET /public/events/:slug/awards — premiação do evento (vazia até publicar os resultados)
  listEventAwards: asyncHandler(async (req: Request, res: Response) => {
    const { slug } = PublicSlugParamDto.parse(req.params);
    const data = await publicProjectService.listPublicEventAwardsService(slug, resolvePublicViewer(req));
    return handleSuccess({ res, data, type: "public-event-awards" });
  }),

  // GET /public/projects/:slug — detalhe (aceita slug antigo; `canonicalSlug` indica o vigente)
  getProject: asyncHandler(async (req: Request, res: Response) => {
    const { slug } = PublicSlugParamDto.parse(req.params);
    const project = await publicProjectService.getPublicProjectBySlugService(
      slug,
      resolvePublicViewer(req),
    );
    return handleSuccess({ res, data: project, type: "public-project" });
  }),
};
