import { DisciplineDocument, IDiscipline } from "@app-types/models/discipline.model";
import { DisciplineModel } from "../models/discipline.model";
import { FilterQuery } from "mongoose";

/**
 * Repository de Discipline
 * - encapsula queries ao Mongo/Mongoose
 * - aplica projeções/lean quando apropriado
 */

/**
 * Create
 */
export const createDiscipline = async (payload: Partial<IDiscipline> & { createdBy?: string | null }) => {
  const doc = await DisciplineModel.create(payload);
  return doc;
};

/**
 * Finders básicos
 */
export const findDisciplineById = (id: string) =>
  DisciplineModel.findById(id).where({ isDeleted: false });

export const findDisciplineByIdLean = async (id: string) =>
  DisciplineModel.findById(id).where({ isDeleted: false }).lean();

export const findDisciplineByNameAndEvent = (name: string, eventId?: string) => {
  const q: any = { name, isDeleted: false };
  if (eventId) q.eventId = eventId;
  return DisciplineModel.findOne(q);
};

/**
 * Busca paginada / filtros
 * - search: busca por começo do nome (startsWith)
 * - eventId: filtra por evento
 */
export const findDisciplines = async ({
  search = "",
  eventId,
  skip = 0,
  limit = 10,
}: {
  search?: string;
  eventId?: string | null;
  skip?: number;
  limit?: number;
}) => {
  const query: FilterQuery<DisciplineDocument> = { isDeleted: false };

  if (eventId) query.eventId = eventId;

  if (search && search.trim().length > 0) {
    const escaped = search.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const re = new RegExp("^" + escaped, "i");
    query.$or = [{ name: re }, { description: re }];
  }

  const docs = await DisciplineModel.find(query)
    .sort({ name: 1 })
    .skip(skip)
    .limit(limit)
    .lean();

  return docs;
};

export const countDisciplines = async ({ search = "", eventId }: { search?: string; eventId?: string | null }) => {
  const query: any = { isDeleted: false };
  if (eventId) query.eventId = eventId;

  if (search && search.trim().length > 0) {
    const escaped = search.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const re = new RegExp("^" + escaped, "i");
    query.$or = [{ name: re }, { description: re }];
  }

  return DisciplineModel.countDocuments(query).exec();
};

/**
 * Updates / deletes
 */
export const updateDisciplineById = (id: string, updates: Partial<IDiscipline> & { updatedBy?: string }) =>
  DisciplineModel.findByIdAndUpdate(id, { $set: updates }, { new: true });

export const softDeleteDisciplineById = (id: string, deletedBy?: string) =>
  DisciplineModel.findByIdAndUpdate(
    id,
    { $set: { isDeleted: true, deletedAt: new Date(), deletedBy: deletedBy || null } },
    { new: true }
  );

export const hardDeleteDisciplineById = (id: string) => DisciplineModel.findByIdAndDelete(id);

export const DisciplineRepository = {
  create: createDiscipline,
  findById: findDisciplineById,
  findByIdLean: findDisciplineByIdLean,
  findByNameAndEvent: findDisciplineByNameAndEvent,
  findPaged: findDisciplines,
  count: countDisciplines,
  updateById: updateDisciplineById,
  softDeleteById: softDeleteDisciplineById,
  hardDeleteById: hardDeleteDisciplineById,
};