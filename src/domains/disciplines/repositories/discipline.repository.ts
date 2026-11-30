import {
  DisciplineDocument,
  IDiscipline,
} from "@domains/disciplines/models/discipline.model.types";
import { DisciplineModel } from "../models/discipline.model";
import { ProjectModel } from "@domains/projects/models/project.model";
import { FilterQuery, Types } from "mongoose";
import { DisciplineAcademicResponsibleFilterValue, DisciplineTypeFilterValue } from "../helpers/parseQuery";
import { mapDisciplineSortToDatabase } from "../helpers/mapDisciplineSortToDatabase";

export const createDiscipline = async (
  payload: Partial<IDiscipline> & { createdBy?: Types.ObjectId | null },
) => {
  return DisciplineModel.create(payload);
};

export const findDisciplineById = (id: string) =>
  DisciplineModel.findById(id).where({ isDeleted: false });

export const findDisciplineByIdLean = (id: string) =>
  DisciplineModel.findById(id).where({ isDeleted: false }).lean();

/** Mesmo nome no mesmo dono (evento ou apresentação) — `null` casa com campo ausente nos docs antigos. */
export const findDisciplineByNameAndEvent = (
  name: string,
  eventId?: string | null,
  presentationId?: string | null,
) => {
  const q: FilterQuery<DisciplineDocument> = {
    name,
    isDeleted: false,
    eventId: eventId ?? null,
    presentationId: presentationId ?? null,
  };
  return DisciplineModel.findOne(q);
};

type DisciplineQueryOpts = {
  search?: string;
  eventId?: string | null;
  type?: DisciplineTypeFilterValue;
  academicResponsible?: DisciplineAcademicResponsibleFilterValue;
  ids?: string[] | null;
};

const buildDisciplineQuery = ({
  search = "",
  eventId,
  type,
  academicResponsible,
  ids,
}: DisciplineQueryOpts): FilterQuery<DisciplineDocument> => {
  const query: FilterQuery<DisciplineDocument> = { isDeleted: false };

  if (eventId) query.eventId = eventId;
  if (ids && ids.length > 0) query._id = { $in: ids };

  if (search.trim().length > 0) {
    const escaped = search.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const re = new RegExp("^" + escaped, "i");
    query.$or = [{ name: re }, { description: re }];
  }

  if (type === "template") query.isTemplate = true;
  else if (type === "custom") query.isTemplate = false;

  if (academicResponsible === "missing") query.academicResponsibles = { $size: 0 };

  return query;
};

export const findDisciplines = async ({
  search = "",
  eventId,
  type,
  academicResponsible,
  ids,
  sort,
  skip = 0,
  limit = 10,
}: DisciplineQueryOpts & { sort?: string; skip?: number; limit?: number }) => {
  const query = buildDisciplineQuery({ search, eventId, type, academicResponsible, ids });

  return DisciplineModel.find(query)
    .sort(mapDisciplineSortToDatabase(sort) ?? { name: 1, _id: 1 })
    .skip(skip)
    .limit(limit)
    .lean();
};

export const countDisciplines = async ({ search = "", eventId, type, academicResponsible, ids }: DisciplineQueryOpts) => {
  const query = buildDisciplineQuery({ search, eventId, type, academicResponsible, ids });
  return DisciplineModel.countDocuments(query).exec();
};

/**
 * Todas as disciplinas que batem em search/type/eventId, sem paginação —
 * usada só quando o filtro de vinculação (linkage) ou o sort "mostProjects"
 * estão ativos: como projectsCount não é um campo persistido em Discipline
 * (é calculado a partir de Project), não dá pra filtrar/ordenar por ele
 * direto na query paginada — precisa buscar tudo, cruzar com a contagem de
 * projetos e paginar em memória (ver listDisciplinesService).
 */
export const findAllDisciplinesForComputedFilter = async ({
  search = "",
  eventId,
  type,
  academicResponsible,
}: DisciplineQueryOpts) => {
  const query = buildDisciplineQuery({ search, eventId, type, academicResponsible });
  return DisciplineModel.find(query).lean();
};

/**
 * Contagem de projetos vinculados por disciplina, para todas as disciplinas
 * de um evento — uma única aggregation sobre Project (sem $lookup, só
 * group-by) em vez de uma query por disciplina.
 */
export const getProjectsCountMapForEvent = async (
  eventId: string,
): Promise<Map<string, number>> => {
  if (!Types.ObjectId.isValid(eventId)) return new Map();

  const rows = await ProjectModel.aggregate([
    { $match: { eventId: new Types.ObjectId(eventId), isDeleted: false } },
    { $unwind: "$disciplineIds" },
    { $group: { _id: "$disciplineIds", count: { $sum: 1 } } },
  ]);

  return new Map(rows.map((r: { _id: Types.ObjectId; count: number }) => [String(r._id), r.count]));
};

export const updateDisciplineById = (
  id: string,
  updates: Partial<IDiscipline> & { updatedBy?: Types.ObjectId | null },
) => DisciplineModel.findByIdAndUpdate(id, { $set: updates }, { new: true });

export const softDeleteDisciplineById = (
  id: string,
  deletedBy?: Types.ObjectId | null,
) =>
  DisciplineModel.findByIdAndUpdate(
    id,
    {
      $set: {
        isDeleted: true,
        deletedAt: new Date(),
        deletedBy: deletedBy ?? null,
      },
    },
    { new: true },
  );

export const hardDeleteDisciplineById = (id: string) =>
  DisciplineModel.findByIdAndDelete(id);

/** Id + nome das disciplinas ativas do dono (evento ou apresentação) — base da deduplicação por nome. */
export const findDisciplineKeysByOwner = (eventId: string | null, presentationId: string | null) =>
  DisciplineModel.find({ eventId, presentationId, isDeleted: false }).select("_id name").lean().exec();

export const DisciplineRepository = {
  findKeysByOwner: findDisciplineKeysByOwner,
  create: createDiscipline,
  findById: findDisciplineById,
  findByIdLean: findDisciplineByIdLean,
  findByNameAndEvent: findDisciplineByNameAndEvent,
  findPaged: findDisciplines,
  count: countDisciplines,
  findAllForComputedFilter: findAllDisciplinesForComputedFilter,
  getProjectsCountMapForEvent,
  updateById: updateDisciplineById,
  softDeleteById: softDeleteDisciplineById,
  hardDeleteById: hardDeleteDisciplineById,
};
