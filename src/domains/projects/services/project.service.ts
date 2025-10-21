import { Types } from "mongoose";
import { BadRequestError, NotFoundError, } from "@utils/errors";
import { ProjectDocument } from "@app-types/models/project.model.types";
import { ProjectRepository } from "../repositories/project.repository";

type CreateOpts = Partial<ProjectDocument> & { createdBy?: string | null };

export const createProjectService = async (opts: CreateOpts) => {
  const { name, groupMembers, eventId, createdBy } = opts;

  if (!name) throw new BadRequestError("O nome do projeto é obrigatório");
  if (!eventId) throw new BadRequestError("eventId é obrigatório");
  if (!groupMembers || !Array.isArray(groupMembers) || groupMembers.length === 0)
    throw new BadRequestError("É necessário pelo menos um membro no grupo");

  const payload: Partial<ProjectDocument> = {
    name,
    description: opts.description || "",
    groupMembers,
    eventId: Types.ObjectId.isValid(String(eventId)) ? new Types.ObjectId(String(eventId)) : (eventId as any),
    disciplineIds: opts.disciplineIds || [],
    formIds: opts.formIds || [],
    evaluationIds: opts.evaluationIds || [],
    status: opts.status || "draft",
    submissionDate: opts.submissionDate || null,
    createdBy: createdBy || null,
  };

  const created = await ProjectRepository.create(payload);
  return created;
};

export const getProjectByIdService = async (id: string) => {
  if (!Types.ObjectId.isValid(id)) throw new BadRequestError("ID inválido");
  const project = await ProjectRepository.findById(id);
  if (!project) throw new NotFoundError("Projeto não encontrado");
  return project;
};

export const listProjectsService = async (opts: { eventId?: string; page?: number; limit?: number }) => {
  const page = Math.max(1, opts.page || 1);
  const limit = Math.min(100, opts.limit || 10);
  return ProjectRepository.findPaged({ eventId: opts.eventId, page, limit });
};

export const updateProjectService = async (id: string, updates: Partial<ProjectDocument>, updatedBy?: string | Types.ObjectId | null) => {
  if (!Types.ObjectId.isValid(id)) throw new BadRequestError("ID inválido" );
  const updatedByOid = updatedBy && Types.ObjectId.isValid(String(updatedBy))
    ? new Types.ObjectId(String(updatedBy))
    : null;

  const payload = { ...updates, updatedBy: updatedByOid };
  const updated = await ProjectRepository.updateById(id, payload);
  if (!updated) throw new NotFoundError("Projeto não encontrado para atualizar");
  return updated;
};

export const publishProjectService = async (id: string, updatedBy?: string | Types.ObjectId | null) => {
  return updateProjectService(id, { status: "submitted" }, updatedBy);
};

export const archiveProjectService = async (id: string, archivedBy?: string | null) => {
  const archived = await ProjectRepository.setArchived(id, true, archivedBy);
  if (!archived) throw new NotFoundError("Projeto não encontrado para arquivar");
  return archived;
};

export const unarchiveProjectService = async (id: string, archivedBy?: string | null) => {
  const unarchived = await ProjectRepository.setArchived(id, false, archivedBy);
  if (!unarchived) throw new NotFoundError("Projeto não encontrado para desarquivar");
  return unarchived;
};

export const deleteProjectService = async (id: string, deletedBy?: string | null, hard = false) => {
  if (!Types.ObjectId.isValid(id)) throw new BadRequestError("ID inválido" );
  if (hard) {
    const d = await ProjectRepository.deleteById(id);
    if (!d) throw new NotFoundError("Projeto não encontrado para remoção");
    return d;
  }
  const d = await ProjectRepository.softDeleteById(id, deletedBy || null);
  if (!d) throw new NotFoundError("Projeto não encontrado para remoção");
  return d;
};

export const linkDisciplineService = async (projectId: string, disciplineId: string) => {
  if (!Types.ObjectId.isValid(projectId) || !Types.ObjectId.isValid(disciplineId))
    throw new BadRequestError("IDs inválidos");

  const updated = await ProjectRepository.addDisciplineToProject(projectId, disciplineId);
  if (!updated) throw new NotFoundError("Projeto não encontrado para vincular disciplina");
  return updated;
};

export const ProjectService = {
  createProjectService,
  getProjectByIdService,
  listProjectsService,
  updateProjectService,
  publishProjectService,
  archiveProjectService,
  unarchiveProjectService,
  deleteProjectService,
  linkDisciplineService,
};