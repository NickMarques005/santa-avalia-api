import { Types, FilterQuery } from "mongoose";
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

/** Paginação / listagem por eventId (opcional) */
export const findProjectsPaged = async (opts: {
  eventId?: string;
  page?: number;
  limit?: number;
  skip?: number;
}) => {
  const { eventId, page = 1, limit = 10 } = opts;
  const skip = opts.skip ?? (page - 1) * limit;

  const query: FilterQuery<ProjectDocument> = { isDeleted: false };
  if (eventId) query.eventId = eventId;

  const [items, total] = await Promise.all([
    ProjectModel.find(query)
      .sort({ createdAt: -1 })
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

/** Soft delete (usa campos do lifecycle) */
export const softDeleteById = async (id: string, deletedBy?: string | null) => {
  return ProjectModel.findByIdAndUpdate(
    id,
    {
      $set: {
        isDeleted: true,
        deletedAt: new Date(),
        deletedBy: deletedBy || null,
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
  archivedBy?: string | null,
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
