import { Request, Response } from "express";
import { asyncHandler } from "@utils/handlers/async/asyncHandler";
import { handleSuccess } from "@utils/handlers/response/responseHandler";
import { ProjectService } from "../services/project.service";
import { DisciplineService } from "@domains/discipline/services/discipline.services";
import { BulkProjectIdsDto, CreateProjectDto, ImportProjectsDto, UpdateProjectDto } from "../dtos/project.dto";
import { parsePageLimit } from "@utils/helpers/parse/query/parsePagination.helper";
import { parseIdsFilter } from "@utils/helpers/parse/query/parseIdsFilter.helper";

export const projectController = {
  createProject: asyncHandler(async (req: Request, res: Response) => {
    const eventId = req.params.eventId;
    const uid = req.user!.uid;
    const dto = CreateProjectDto.parse(req.body);
    const created = await ProjectService.createProjectService({
      ...dto,
      eventId,
      createdBy: uid,
    });
    return handleSuccess({
      res,
      status: 201,
      message: "Projeto criado",
      data: created,
      type: "project",
    });
  }),

  importProjects: asyncHandler(async (req: Request, res: Response) => {
    const { items } = ImportProjectsDto.parse(req.body);
    const result = await ProjectService.importProjectsService(req.params.eventId, items, req.user!.uid);
    return handleSuccess({
      res,
      status: 201,
      message: `${result.created.length} projeto(s) importado(s)${result.skipped.length ? `, ${result.skipped.length} ignorado(s)` : ""}`,
      data: result,
      type: "project",
    });
  }),

  getAllProjects: asyncHandler(async (req: Request, res: Response) => {
    const ids = parseIdsFilter(req);
    const { page, limit } = ids ? { page: 1, limit: ids.length } : parsePageLimit(req);
    const eventId =
      req.params.eventId || (req.query.eventId as string) || null;
    const search = (req.query.search as string) || "";
    const disciplineId = (req.query.disciplineId as string) || null;
    const sort = (req.query.sort as string) || null;
    const needsAttention = req.query.needsAttention === "true";
    // "all"/ausente = não filtra; "true"/"false" filtram por isPublished e
    // pelo "Agendado" real (ver Project.isScheduled) respectivamente.
    const rawIsPublished = (req.query.isPublished as string) || null;
    const isPublished =
      rawIsPublished === "true" ? true : rawIsPublished === "false" ? false : null;
    const rawScheduled = (req.query.scheduled as string) || null;
    const scheduled =
      rawScheduled === "true" ? true : rawScheduled === "false" ? false : null;
    // Opt-in: só resolve as tags de disciplina (1 query extra pela união
    // de disciplineIds da página) quando o consumidor pede — a maioria das
    // listagens de projeto não usa isso (RDN-3D §3).
    const includeCompactDisciplines = ((req.query.include as string) || "")
      .split(",")
      .map((s) => s.trim())
      .includes("compactDisciplines");
    const result = await ProjectService.listProjectsService({
      eventId,
      search,
      disciplineId,
      sort,
      needsAttention,
      isPublished,
      scheduled,
      page,
      limit,
      includeCompactDisciplines,
      ids,
    });
    return handleSuccess({
      res,
      message: "Projetos listados",
      data: result.items,
      meta: {
        page: result.page,
        limit: result.limit,
        total: result.total,
        totalPages: result.totalPages,
        // Total do evento, independente dos filtros (mesmo padrão de meta.counts das outras listagens)
        ...(result.attentionTotal !== undefined && { counts: { attention: result.attentionTotal } }),
      },
      type: "projects",
    });
  }),

  getProjectById: asyncHandler(async (req: Request, res: Response) => {
    const item = await ProjectService.getProjectDetailService(
      req.params.projectId,
      req.params.eventId,
    );
    return handleSuccess({
      res,
      message: "Projeto encontrado",
      data: item,
      type: "project",
    });
  }),

  updateProject: asyncHandler(async (req: Request, res: Response) => {
    const uid = req.user!.uid;
    await ProjectService.assertProjectBelongsToEvent(req.params.projectId, req.params.eventId);
    const dto = UpdateProjectDto.parse(req.body);
    const updated = await ProjectService.updateProjectService(
      req.params.projectId,
      dto,
      uid,
    );
    return handleSuccess({
      res,
      message: "Projeto atualizado",
      data: updated,
      type: "project",
    });
  }),

  publishProject: asyncHandler(async (req: Request, res: Response) => {
    const uid = req.user!.uid;
    await ProjectService.assertProjectBelongsToEvent(req.params.projectId, req.params.eventId);
    const published = await ProjectService.publishProjectService(req.params.projectId, uid);
    return handleSuccess({ res, message: "Projeto publicado", data: published, type: "project" });
  }),

  unpublishProject: asyncHandler(async (req: Request, res: Response) => {
    const uid = req.user!.uid;
    await ProjectService.assertProjectBelongsToEvent(req.params.projectId, req.params.eventId);
    const unpublished = await ProjectService.unpublishProjectService(req.params.projectId, uid);
    return handleSuccess({ res, message: "Projeto despublicado", data: unpublished, type: "project" });
  }),

  emergencyUnpublishProject: asyncHandler(async (req: Request, res: Response) => {
    const uid = req.user!.uid;
    await ProjectService.assertProjectBelongsToEvent(req.params.projectId, req.params.eventId);
    const unpublished = await ProjectService.emergencyUnpublishProjectService(req.params.projectId, uid);
    return handleSuccess({ res, message: "Projeto despublicado (override de emergência)", data: unpublished, type: "project" });
  }),

  archiveProject: asyncHandler(async (req: Request, res: Response) => {
    const uid = req.user!.uid;
    await ProjectService.assertProjectBelongsToEvent(req.params.projectId, req.params.eventId);
    const archived = await ProjectService.archiveProjectService(
      req.params.projectId,
      uid,
    );
    return handleSuccess({
      res,
      message: "Projeto arquivado",
      data: archived,
      type: "project",
    });
  }),

  unarchiveProject: asyncHandler(async (req: Request, res: Response) => {
    const uid = req.user!.uid;
    await ProjectService.assertProjectBelongsToEvent(req.params.projectId, req.params.eventId);
    const unarchived = await ProjectService.unarchiveProjectService(
      req.params.projectId,
      uid,
    );
    return handleSuccess({
      res,
      message: "Projeto desarquivado",
      data: unarchived,
      type: "project",
    });
  }),

  deleteProject: asyncHandler(async (req: Request, res: Response) => {
    const uid = req.user!.uid;
    await ProjectService.assertProjectBelongsToEvent(req.params.projectId, req.params.eventId);
    const hard = req.query.hard === "true";
    await ProjectService.deleteProjectService(
      req.params.projectId,
      uid,
      hard,
    );
    return handleSuccess({ res, message: "Projeto removido" });
  }),

  // Bulk-delete: 1 endpoint só, nunca o frontend chamando deleteProject em loop.
  deleteManyProjects: asyncHandler(async (req: Request, res: Response) => {
    const eventId = req.params.eventId;
    const uid = req.user!.uid;
    const { ids } = BulkProjectIdsDto.parse(req.body);
    const hard = req.query.hard === "true";
    const result = await ProjectService.deleteManyProjectsService(ids, eventId, uid, hard);
    return handleSuccess({
      res,
      message: `${result.deleted.length} projeto(s) removido(s)${result.failed.length ? `, ${result.failed.length} falharam` : ""}`,
      data: result,
      type: "project",
    });
  }),

  // Bulk-publish: 1 endpoint só; cada projeto passa pelas regras do publish singular e falha isolado.
  publishManyProjects: asyncHandler(async (req: Request, res: Response) => {
    const eventId = req.params.eventId;
    const uid = req.user!.uid;
    const { ids } = BulkProjectIdsDto.parse(req.body);
    const result = await ProjectService.publishManyProjectsService(ids, eventId, uid);
    return handleSuccess({
      res,
      message: `${result.published.length} projeto(s) publicado(s)${result.failed.length ? `, ${result.failed.length} falharam` : ""}`,
      data: result,
      type: "project",
    });
  }),

  // Bulk-archive: 1 endpoint só, mesmo padrão de deleteManyProjects.
  archiveManyProjects: asyncHandler(async (req: Request, res: Response) => {
    const eventId = req.params.eventId;
    const uid = req.user!.uid;
    const { ids } = BulkProjectIdsDto.parse(req.body);
    const result = await ProjectService.archiveManyProjectsService(ids, eventId, uid);
    return handleSuccess({
      res,
      message: `${result.archived.length} projeto(s) arquivado(s)${result.failed.length ? `, ${result.failed.length} falharam` : ""}`,
      data: result,
      type: "project",
    });
  }),

  linkDiscipline: asyncHandler(async (req: Request, res: Response) => {
    const eventId = req.params.eventId;
    await Promise.all([
      ProjectService.assertProjectBelongsToEvent(req.params.projectId, eventId),
      DisciplineService.assertDisciplineBelongsToEvent(req.params.disciplineId, eventId),
    ]);
    const updated = await ProjectService.linkDisciplineService(
      req.params.projectId,
      req.params.disciplineId,
    );
    return handleSuccess({
      res,
      message: "Disciplina vinculada ao projeto",
      data: updated,
      type: "project",
    });
  }),
};
