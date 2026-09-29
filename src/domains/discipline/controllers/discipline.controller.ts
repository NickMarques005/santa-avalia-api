import { Request, Response } from "express";
import { asyncHandler } from "@utils/handlers/async/asyncHandler";
import { handleSuccess } from "@utils/handlers/response/responseHandler";
import { DisciplineService } from "../services/discipline.services";
import {
  ApplyDisciplineTemplateDto,
  CreateDisciplineDto,
  CreateManyDisciplinesDto,
  DeleteManyDisciplinesDto,
  UnlinkDisciplineProjectsDto,
  UpdateDisciplineDto,
} from "../dtos/discipline.dto";
import { parsePageLimit } from "@utils/helpers/parse/query/parsePagination.helper";
import { parseSort } from "@utils/helpers/parse/query/parseSort.helper";
import { parseIdsFilter } from "@utils/helpers/parse/query/parseIdsFilter.helper";
import {
  parseDisciplineAcademicResponsibleFilter,
  parseDisciplineLinkageFilter,
  parseDisciplineTypeFilter,
} from "../helpers/parseQuery";

export const disciplineController = {
  createDiscipline: asyncHandler(async (req: Request, res: Response) => {
    const eventId = req.params.eventId;
    const uid = req.user!.uid;
    const dto = CreateDisciplineDto.parse(req.body);
    const created = await DisciplineService.createDisciplineService({
      ...dto,
      eventId,
      createdBy: uid,
      isAdmin: req.user!.role === "administrador",
    });
    return handleSuccess({
      res,
      status: 201,
      message: "Disciplina criada com sucesso",
      data: created,
      type: "discipline",
    });
  }),

  createManyDisciplines: asyncHandler(async (req: Request, res: Response) => {
    const eventId = req.params.eventId;
    const uid = req.user!.uid;
    const { items } = CreateManyDisciplinesDto.parse(req.body);
    const result = await DisciplineService.createManyDisciplinesService(
      items.map((dto) => ({
        ...dto,
        eventId,
        createdBy: uid,
        isAdmin: req.user!.role === "administrador",
      })),
    );
    return handleSuccess({
      res,
      status: 201,
      message: `${result.created.length} disciplina(s) criada(s)${result.failed.length ? `, ${result.failed.length} falharam` : ""}`,
      data: result,
      type: "discipline",
    });
  }),

  applyTemplate: asyncHandler(async (req: Request, res: Response) => {
    const eventId = req.params.eventId;
    const uid = req.user!.uid;
    const { templateId } = ApplyDisciplineTemplateDto.parse(req.body);
    const created = await DisciplineService.applyDisciplineTemplateService(
      eventId,
      templateId,
      uid,
      req.user!.role === "administrador",
    );
    return handleSuccess({
      res,
      status: 201,
      message: "Disciplina criada a partir do template",
      data: created,
      type: "discipline",
    });
  }),

  saveAsTemplate: asyncHandler(async (req: Request, res: Response) => {
    const { id } = req.params;
    const uid = req.user!.uid;
    await DisciplineService.assertDisciplineBelongsToEvent(id, req.params.eventId);
    const template = await DisciplineService.saveDisciplineAsTemplateService(id, uid);
    return handleSuccess({
      res,
      status: 201,
      message: "Disciplina salva como template",
      data: template,
      type: "template",
    });
  }),

  updateDiscipline: asyncHandler(async (req: Request, res: Response) => {
    const { id } = req.params;
    const uid = req.user!.uid;
    await DisciplineService.assertDisciplineBelongsToEvent(id, req.params.eventId);
    const dto = UpdateDisciplineDto.parse(req.body);
    const updated = await DisciplineService.updateDisciplineService(
      id,
      dto,
      uid,
    );
    return handleSuccess({
      res,
      message: "Disciplina atualizada",
      data: updated,
      type: "discipline",
    });
  }),

  deleteDiscipline: asyncHandler(async (req: Request, res: Response) => {
    const { id } = req.params;
    const uid = req.user!.uid;
    await DisciplineService.assertDisciplineBelongsToEvent(id, req.params.eventId);
    const hard = req.query.hard === "true";
    await DisciplineService.deleteDisciplineService(id, uid, hard);
    return handleSuccess({ res, message: "Disciplina removida" });
  }),

  deleteManyDisciplines: asyncHandler(async (req: Request, res: Response) => {
    const eventId = req.params.eventId;
    const uid = req.user!.uid;
    const { ids } = DeleteManyDisciplinesDto.parse(req.body);
    const result = await DisciplineService.deleteManyDisciplinesService(ids, eventId, uid);
    return handleSuccess({
      res,
      message: `${result.deleted.length} disciplina(s) removida(s)${result.failed.length ? `, ${result.failed.length} falharam` : ""}`,
      data: result,
      type: "discipline",
    });
  }),

  unlinkDisciplineProjects: asyncHandler(async (req: Request, res: Response) => {
    const { id } = req.params;
    const eventId = req.params.eventId;
    const uid = req.user!.uid;
    await DisciplineService.assertDisciplineBelongsToEvent(id, eventId);
    const { projectIds } = UnlinkDisciplineProjectsDto.parse(req.body);
    const result = await DisciplineService.unlinkDisciplineFromProjectsService(id, eventId, projectIds, uid);
    return handleSuccess({
      res,
      message: `${result.unlinkedCount} projeto(s) desvinculado(s)`,
      data: result,
      type: "discipline",
    });
  }),

  getAllDisciplines: asyncHandler(async (req: Request, res: Response) => {
    const ids = parseIdsFilter(req);
    const { page, limit } = ids
      ? { page: 1, limit: ids.length }
      : parsePageLimit(req);
    const search = (req.query.search as string) || "";
    // Prioriza o eventId do param de rota (contexto de sub-rota de evento)
    const eventId =
      req.params.eventId || (req.query.eventId as string) || null;
    const sort = parseSort(req);
    const type = parseDisciplineTypeFilter(req);
    const linkage = parseDisciplineLinkageFilter(req);
    const academicResponsible = parseDisciplineAcademicResponsibleFilter(req);
    const result = await DisciplineService.listDisciplinesService({
      search,
      eventId,
      page,
      limit,
      type,
      linkage,
      academicResponsible,
      sort,
      ids,
    });
    return handleSuccess({
      res,
      message: "Disciplinas listadas",
      data: result.items,
      meta: {
        page: result.page,
        limit: result.limit,
        total: result.total,
        totalPages: result.totalPages,
      },
      type: "discipline",
    });
  }),

  getDisciplineById: asyncHandler(async (req: Request, res: Response) => {
    const { id } = req.params;
    const item = await DisciplineService.getDisciplineDetailService(id, req.params.eventId);
    return handleSuccess({
      res,
      message: "Disciplina encontrada",
      data: item,
      type: "discipline",
    });
  }),
};
