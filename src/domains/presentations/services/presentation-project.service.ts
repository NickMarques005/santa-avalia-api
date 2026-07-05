import { Types } from "mongoose";
import { BadRequestError, ForbiddenError, NotFoundError } from "@utils/errors";
import { PresentationProject } from "@app-types/features/presentation/presentation.types";
import { PresentationProjectRepository } from "../repositories/presentation-project.repository";
import { PresentationRepository } from "../repositories/presentation.repository";
import {
  CreatePresentationProjectInput,
  UpdatePresentationProjectInput,
} from "../dtos/presentation-project.dto";
import formatEntityId from "@utils/helpers/format/formatEntityId.helpers";

const fmt = <T = PresentationProject>(doc: unknown): T =>
  formatEntityId(doc, { removeV: true, dateToIso: true, deep: true }) as T;

/** Verifica que uid é participante da apresentação */
async function assertIsParticipant(presentationId: string, uid: string): Promise<void> {
  const presentation = await PresentationRepository.findById(presentationId);
  if (!presentation || presentation.isDeleted) {
    throw new NotFoundError("Apresentação não encontrada.");
  }

  const creatorId = presentation.creatorId?.toString();
  const isParticipant = presentation.participants?.some(
    (p) => p.userId?.toString() === uid,
  );
  if (creatorId !== uid && !isParticipant) {
    throw new ForbiddenError("Você não é participante desta apresentação.");
  }
}

export const createPresentationProjectService = async (
  uid: string,
  presentationId: string,
  dto: CreatePresentationProjectInput,
): Promise<PresentationProject> => {
  if (!Types.ObjectId.isValid(presentationId)) throw new BadRequestError("presentationId inválido.");

  await assertIsParticipant(presentationId, uid);

  const created = await PresentationProjectRepository.create({
    presentationId: new Types.ObjectId(presentationId),
    name: dto.name,
    description: dto.description ?? null,
    image: dto.image ?? null,
    groupMembers: (dto.groupMembers ?? []) as any,
    formIds: [],
    totalGrade: null,
  } as any);

  await PresentationRepository.addProject(presentationId, created._id as Types.ObjectId);

  return fmt(created.toObject());
};

export const getPresentationProjectByIdService = async (
  uid: string,
  presentationId: string,
  projectId: string,
): Promise<PresentationProject> => {
  if (!Types.ObjectId.isValid(projectId)) throw new BadRequestError("ID inválido.");

  await assertIsParticipant(presentationId, uid);

  const project = await PresentationProjectRepository.findById(projectId);
  if (!project || project.presentationId?.toString() !== presentationId) {
    throw new NotFoundError("Projeto não encontrado.");
  }
  return fmt(project);
};

export const listPresentationProjectsService = async (
  uid: string,
  presentationId: string,
  opts: { page?: number; limit?: number },
): Promise<{
  items: PresentationProject[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}> => {
  if (!Types.ObjectId.isValid(presentationId)) throw new BadRequestError("presentationId inválido.");

  await assertIsParticipant(presentationId, uid);

  const page = Math.max(1, opts.page ?? 1);
  const limit = Math.min(100, opts.limit ?? 20);
  const result = await PresentationProjectRepository.findPaged({ presentationId, page, limit });
  return { ...result, items: result.items.map((p) => fmt(p)) };
};

export const updatePresentationProjectService = async (
  uid: string,
  presentationId: string,
  projectId: string,
  dto: UpdatePresentationProjectInput,
): Promise<PresentationProject> => {
  if (!Types.ObjectId.isValid(projectId)) throw new BadRequestError("ID inválido.");

  await assertIsParticipant(presentationId, uid);

  const existing = await PresentationProjectRepository.findById(projectId);
  if (!existing || existing.presentationId?.toString() !== presentationId) {
    throw new NotFoundError("Projeto não encontrado.");
  }

  const updated = await PresentationProjectRepository.updateById(projectId, dto as any);
  if (!updated) throw new NotFoundError("Projeto não encontrado.");
  return fmt(updated);
};

export const deletePresentationProjectService = async (
  uid: string,
  presentationId: string,
  projectId: string,
): Promise<void> => {
  if (!Types.ObjectId.isValid(projectId)) throw new BadRequestError("ID inválido.");

  await assertIsParticipant(presentationId, uid);

  const existing = await PresentationProjectRepository.findById(projectId);
  if (!existing || existing.presentationId?.toString() !== presentationId) {
    throw new NotFoundError("Projeto não encontrado.");
  }

  await PresentationProjectRepository.delete(projectId);
  await PresentationRepository.removeProject(presentationId, projectId);
};

export const PresentationProjectService = {
  createPresentationProjectService,
  getPresentationProjectByIdService,
  listPresentationProjectsService,
  updatePresentationProjectService,
  deletePresentationProjectService,
};
