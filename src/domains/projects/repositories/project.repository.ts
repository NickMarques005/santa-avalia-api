import { Types, FilterQuery, SortOrder } from "mongoose";
import { ProjectModel } from "../models/project.model";
import { ProjectDocument } from "@app-types/models/project.model.types";

export const createProject = async (data: Partial<ProjectDocument>) => {
  return ProjectModel.create(data);
};

export const findProjectById = async (id: string | Types.ObjectId) => {
  return ProjectModel.findById(id).exec();
};

export const findProjectByIdLean = async (id: string | Types.ObjectId) => {
  return ProjectModel.findById(id).lean().exec();
};

export const findAllProjects = async () => {
  return ProjectModel.find().exec();
};

type ProjectQueryOpts = {
  search?: string;
  eventId?: string | null;
  /** Vários eventos de uma vez (busca global); ignorado quando `eventId` vem. */
  eventIds?: string[] | null;
  disciplineId?: string | null;
  isPublished?: boolean | null;
  excludeIds?: string[] | null;
  ids?: string[] | null;
};

const buildProjectQuery = ({
  search = "",
  eventId,
  eventIds,
  disciplineId,
  isPublished,
  excludeIds,
  ids,
}: ProjectQueryOpts): FilterQuery<ProjectDocument> => {
  const query: FilterQuery<ProjectDocument> = { isDeleted: false };

  if (eventId) query.eventId = eventId;
  else if (eventIds) query.eventId = { $in: eventIds.map((id) => new Types.ObjectId(id)) };
  if (disciplineId) query.disciplineIds = disciplineId;
  if (isPublished != null) query.isPublished = isPublished;

  // `ids` (inclusão) e `excludeIds` (exclusão) são usados por chamadores
  // independentes (busca compacta por ids específicos, needsAttention,
  // filtro `scheduled`) que podem, em tese, ser combinados na mesma
  // listagem — dois `query._id` diretos se sobrescreveriam; `$and` de
  // `$in`/`$nin` na mesma chave compõe como interseção, que é o esperado.
  const idConstraints: FilterQuery<ProjectDocument>[] = [];
  if (ids && ids.length > 0) idConstraints.push({ _id: { $in: ids } });
  if (excludeIds && excludeIds.length > 0) {
    idConstraints.push({ _id: { $nin: excludeIds.map((id) => new Types.ObjectId(id)) } });
  }
  if (idConstraints.length === 1) Object.assign(query, idConstraints[0]);
  else if (idConstraints.length > 1) query.$and = idConstraints;

  if (search.trim().length > 0) {
    const escaped = search.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const re = new RegExp(escaped, "i");
    query.$or = [{ name: re }, { description: re }, { "groupMembers.name": re }];
  }

  return query;
};

/**
 * Mapeia um sort canônico (recent/nameAsc/nameDesc) para o objeto usado pelo
 * mongoose .sort(). "grade" ordena por `totalGrade` (denormalizado pela consolidação — Fase 4b): maior nota primeiro,
 * sem nota por último. `status` é aceito mas sem efeito (derivado, não persistido).
 */
const mapProjectSortToDatabase = (sort?: string | null): Record<string, SortOrder> | undefined => {
  switch (sort) {
    case "recent":
      return { createdAt: -1, _id: -1 };
    case "nameAsc":
      return { name: 1, _id: 1 };
    case "nameDesc":
      return { name: -1, _id: -1 };
    case "grade":
      return { totalGrade: -1, _id: -1 };
    default:
      return undefined;
  }
};

/** Paginação / listagem por eventId, com busca/status/disciplina/sort opcionais */
export const findProjectsPaged = async (
  opts: ProjectQueryOpts & { page?: number; limit?: number; skip?: number; sort?: string | null },
) => {
  const { eventId, eventIds, disciplineId, search, sort, isPublished, excludeIds, ids, page = 1, limit = 10 } = opts;
  const skip = opts.skip ?? (page - 1) * limit;

  const query = buildProjectQuery({ search, eventId, eventIds, disciplineId, isPublished, excludeIds, ids });

  const [items, total] = await Promise.all([
    ProjectModel.find(query)
      .sort(mapProjectSortToDatabase(sort) ?? { createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .lean()
      .exec(),
    ProjectModel.countDocuments(query).exec(),
  ]);

  return { items, total, page, limit, totalPages: Math.ceil(total / limit) };
};

export const findProjectsByEventId = async (eventId: string) => {
  return ProjectModel.find({ eventId, isDeleted: false }).exec();
};

/** Só os ids dos projetos não excluídos do evento (painel do live — sem carregar os documentos). */
export const findActiveProjectIdsByEventId = async (eventId: string): Promise<Set<string>> => {
  const ids = await ProjectModel.distinct("_id", { eventId, isDeleted: false }).exec();
  return new Set(ids.map((id) => String(id)));
};

/** Busca por líder (groupMembers.id) */
export const findProjectsByLeader = async (memberId: string) => {
  return ProjectModel.find({
    "groupMembers.id": memberId,
    isDeleted: false,
  }).exec();
};

/** Atualiza e retorna novo documento */
export const updateProjectById = async (
  id: string,
  update: Partial<ProjectDocument>,
) => {
  return ProjectModel.findByIdAndUpdate(id, update, { new: true }).exec();
};

/**
 * Soft delete (usa campos do lifecycle). Zera `formIds` — os vínculos
 * (FormAssignment/ProjectSessionAssignment) são rompidos à parte por
 * `FormAssignmentService.cascadeUnlinkFormAssignmentsByProject`, então o
 * projeto não deve carregar referências mortas caso seja restaurado depois.
 */
export const softDeleteById = async (id: string, deletedBy?: Types.ObjectId | null) => {
  return ProjectModel.findByIdAndUpdate(
    id,
    {
      $set: {
        isDeleted: true,
        deletedAt: new Date(),
        deletedBy: deletedBy || null,
        formIds: [],
      },
    },
    { new: true },
  ).exec();
};

/** Hard delete */
export const hardDeleteById = async (id: string) => {
  return ProjectModel.findByIdAndDelete(id).exec();
};

/** Arquiva / desarquiva */
export const setArchived = async (
  id: string,
  archived: boolean,
  archivedBy?: Types.ObjectId | null,
) => {
  return ProjectModel.findByIdAndUpdate(
    id,
    {
      $set: {
        isArchived: archived,
        archivedAt: archived ? new Date() : null,
        archivedBy: archived ? archivedBy || null : null,
        isActive: !archived,
      },
    },
    { new: true },
  ).exec();
};

/** Liga uma disciplina ao projeto (idempotente) */
export const addDisciplineToProject = async (
  projectId: string,
  disciplineId: string,
) => {
  return ProjectModel.findByIdAndUpdate(
    projectId,
    { $addToSet: { disciplineIds: new Types.ObjectId(disciplineId) } },
    { new: true },
  ).exec();
};

export const ProjectRepository = {
  create: createProject,
  findById: findProjectById,
  findByIdLean: findProjectByIdLean,
  findAll: findAllProjects,
  findPaged: findProjectsPaged,
  updateById: updateProjectById,
  deleteById: hardDeleteById,
  softDeleteById,
  findByEventId: findProjectsByEventId,
  findByLeaderId: findProjectsByLeader,
  setArchived,
  addDisciplineToProject,
};

/** Total de projetos ativos por evento numa agregação só — `AcademicEvent.projectIds` não é populado. */
export const countProjectsByEventIds = async (
  eventIds: Array<string | Types.ObjectId>,
): Promise<Map<string, number>> => {
  if (eventIds.length === 0) return new Map();
  const rows = await ProjectModel.aggregate<{ _id: Types.ObjectId; total: number }>([
    { $match: { eventId: { $in: eventIds.map((id) => new Types.ObjectId(String(id))) }, isDeleted: false } },
    { $group: { _id: "$eventId", total: { $sum: 1 } } },
  ]);
  return new Map(rows.map((row) => [String(row._id), row.total]));
};
