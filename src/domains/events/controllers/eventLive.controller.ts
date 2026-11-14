import { Request, Response } from "express";
import { asyncHandler } from "@utils/handlers/async/asyncHandler";
import { handleSuccess } from "@utils/handlers/response/responseHandler";
import { BadRequestError } from "@utils/errors";
import { LiveEvaluationsQueryDto } from "../dtos/eventLiveEvaluationsBoard.dto";
import { LiveProjectsQueryDto } from "../dtos/eventLiveProjects.dto";
import * as eventLiveService from "../services/eventLive.service";
import * as eventLiveEvaluationsService from "../services/eventLiveEvaluations.service";
import * as eventLiveAlertsService from "../services/eventLiveAlerts.service";
import * as eventLiveProjectsService from "../services/eventLiveProjects.service";
import * as eventPostEventService from "../services/eventPostEvent.service";
import { PostEventProjectsQueryDto } from "../dtos/eventPostEvent.dto";

const MAX_ACTIVE_LIMIT = 200;

const parseLimit = (raw: unknown): number | undefined => {
  if (raw === undefined || raw === "") return undefined;
  const limit = Number(raw);
  if (!Number.isInteger(limit) || limit < 1) throw new BadRequestError("limit inválido.");
  return Math.min(limit, MAX_ACTIVE_LIMIT);
};

export const eventLiveController = {
  // GET /:id/live — casca do evento em andamento (membros; `loadEvent` + `requireEventMember` já rodaram)
  retrieveLive: asyncHandler(async (req: Request, res: Response) => {
    const data = await eventLiveService.getEventLive(req.event!, req.user!.uid);
    return handleSuccess({ res, message: "Evento em andamento", data, type: "event" });
  }),

  // GET /:id/live/evaluation-groups?evaluatorId= — sessão → projeto → vínculo → avaliador (+ bucket "sem sessão")
  retrieveEvaluationGroups: asyncHandler(async (req: Request, res: Response) => {
    const evaluatorId = typeof req.query.evaluatorId === "string" ? req.query.evaluatorId : null;
    const data = await eventLiveEvaluationsService.getLiveEvaluationGroups(req.event!, req.user!.uid, evaluatorId);
    return handleSuccess({ res, message: "Avaliações do evento em andamento", data, type: "evaluation" });
  }),

  // GET /:id/live/evaluations?scope&search&status&disciplineId&sessionId&page&pageSize&asOf — aba "Avaliações" (paginada)
  retrieveEvaluations: asyncHandler(async (req: Request, res: Response) => {
    const query = LiveEvaluationsQueryDto.parse(req.query);
    const data = await eventLiveEvaluationsService.getLiveEvaluations(req.event!, req.user!.uid, query);
    return handleSuccess({ res, message: "Avaliações do evento em andamento", data, type: "evaluation" });
  }),

  // GET /:id/live/projects/:projectId/sessions — sessões (e bucket "sem sessão") de 1 projeto
  retrieveProjectSessions: asyncHandler(async (req: Request, res: Response) => {
    const data = await eventLiveEvaluationsService.getLiveProjectSessions(req.event!, req.user!.uid, req.params.projectId);
    return handleSuccess({ res, message: "Sessões do projeto no evento em andamento", data, type: "evaluation" });
  }),

  // GET /:id/live/alerts — o que pede atenção de quem gerencia (calculado na leitura; 403 para os demais membros)
  retrieveAlerts: asyncHandler(async (req: Request, res: Response) => {
    const data = await eventLiveAlertsService.getLiveAlerts(req.event!, req.user!.uid);
    return handleSuccess({ res, message: "Alertas do evento em andamento", data, type: "event" });
  }),

  // GET /:id/live/projects?scope&sort&search&disciplineId&sessionId&state&page&pageSize — aba "Projetos"
  retrieveProjects: asyncHandler(async (req: Request, res: Response) => {
    const query = LiveProjectsQueryDto.parse(req.query);
    const data = await eventLiveProjectsService.getLiveProjects(req.event!, req.user!.uid, query);
    return handleSuccess({ res, message: "Projetos do evento em andamento", data, type: "project" });
  }),

  // GET /:id/live/projects/:projectId — 1 projeto com o agregado das avaliações (404 se não participa do live)
  retrieveProject: asyncHandler(async (req: Request, res: Response) => {
    const data = await eventLiveProjectsService.getLiveProject(req.event!, req.user!.uid, req.params.projectId);
    return handleSuccess({ res, message: "Projeto do evento em andamento", data, type: "project" });
  }),

  // GET /:id/live/active-evaluations?limit= — avaliações em andamento agora
  retrieveActiveEvaluations: asyncHandler(async (req: Request, res: Response) => {
    const data = await eventLiveEvaluationsService.getLiveActiveEvaluations(req.event!, req.user!.uid, {
      limit: parseLimit(req.query.limit),
    });
    return handleSuccess({ res, message: "Avaliações em andamento", data, type: "evaluation" });
  }),

  // GET /:id/post-event — resultado (conforme o papel), engajamento dos avaliadores e participação do usuário
  retrievePostEvent: asyncHandler(async (req: Request, res: Response) => {
    const data = await eventPostEventService.getEventPostEvent(req.event!, req.user!.uid);
    return handleSuccess({ res, message: "Pós-evento", data, type: "event" });
  }),

  // GET /:id/post-event/projects?search&coverage&sort&page&pageSize — cobertura/nota por projeto (403 sem visão de todos)
  retrievePostEventProjects: asyncHandler(async (req: Request, res: Response) => {
    const query = PostEventProjectsQueryDto.parse(req.query);
    const data = await eventPostEventService.getEventPostEventProjects(req.event!, req.user!.uid, query);
    return handleSuccess({ res, message: "Projetos do pós-evento", data, type: "project" });
  }),
};
