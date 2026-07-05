import { Types } from "mongoose";
import {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
} from "@utils/errors";
import {
  CompactPresentation,
  Presentation,
  PresentationParticipant,
} from "@app-types/features/presentation/presentation.types";
import { PresentationDocument } from "@app-types/models/presentation.model.types";
import { PresentationRepository } from "../repositories/presentation.repository";
import {
  CreatePresentationInput,
  UpdatePresentationInput,
} from "../dtos/presentation.dto";
import * as userRepo from "@domains/users/repositories/user.repository";
import formatEntityId from "@utils/helpers/format/formatEntityId.helpers";

const MANAGE_ROLES = ["gerente", "administrador"] as const;

const fmt = <T = Presentation>(doc: unknown): T =>
  formatEntityId(doc, { removeV: true, dateToIso: true, deep: true }) as T;

/** Converte doc do mongoose para Presentation com participantIds extraídos */
function toPresentation(doc: unknown): Presentation {
  const raw = formatEntityId(doc, { removeV: true, dateToIso: true, deep: true }) as any;

  const participantIds: string[] = (raw.participants ?? []).map(
    (p: any) => p.userId?.toString?.() ?? p.userId,
  );

  return { ...raw, participantIds } as Presentation;
}

/** Converte doc para CompactPresentation (sem dados pesados) */
function toCompact(doc: any): CompactPresentation {
  const raw = formatEntityId(doc, { removeV: true, dateToIso: true, deep: true }) as any;
  return {
    id: raw.id,
    name: raw.name,
    description: raw.description ?? null,
    image: raw.image ?? null,
    status: raw.status,
    period: raw.period ?? null,
    creatorId: raw.creatorId?.toString?.() ?? raw.creatorId,
    participantCount: (raw.participants ?? []).length,
    projectCount: (raw.projectIds ?? []).length,
    createdAt: raw.createdAt,
    updatedAt: raw.updatedAt,
  };
}

/** Verifica se userId é criador ou participante com canManage */
function assertCanManage(doc: PresentationDocument, userId: string): void {
  const creatorId = doc.creatorId?.toString();
  if (creatorId === userId) return;

  const uid = new Types.ObjectId(userId);
  const participant = doc.participants?.find(
    (p) => p.userId?.toString() === userId,
  );
  if (!participant?.canManage) {
    throw new ForbiddenError("Você não tem permissão para esta ação.");
  }
}

// ============================================================
// CRUD
// ============================================================

export const createPresentationService = async (
  uid: string,
  dto: CreatePresentationInput,
): Promise<Presentation> => {
  const user = await userRepo.findUserByUid(uid);
  if (!user) throw new NotFoundError("Usuário não encontrado.");
  if (!MANAGE_ROLES.includes(user.role as (typeof MANAGE_ROLES)[number])) {
    throw new ForbiddenError("Apenas gerentes e administradores podem criar apresentações.");
  }

  const creatorId = user._id as Types.ObjectId;
  const canManage = true;

  const created = await PresentationRepository.create({
    name: dto.name,
    description: dto.description ?? null,
    image: dto.image ?? null,
    period: dto.period
      ? {
          startDate: dto.period.startDate ? new Date(dto.period.startDate) : null,
          endDate: dto.period.endDate ? new Date(dto.period.endDate) : null,
          timezone: dto.period.timezone ?? null,
        }
      : null,
    status: "draft",
    creatorId,
    participants: [{ userId: creatorId, joinedAt: new Date(), canManage }],
    projectIds: [],
  } as any);

  return toPresentation(created.toObject());
};

export const getPresentationByIdService = async (
  uid: string,
  presentationId: string,
): Promise<Presentation> => {
  if (!Types.ObjectId.isValid(presentationId)) throw new BadRequestError("ID inválido.");

  const doc = await PresentationRepository.findByIdWithParticipants(presentationId);
  if (!doc || doc.isDeleted) throw new NotFoundError("Apresentação não encontrada.");

  const creatorId = doc.creatorId?.toString();
  const isParticipant = doc.participants?.some(
    (p: any) => p.userId?._id?.toString() === uid || p.userId?.toString() === uid,
  );

  const user = await userRepo.findUserByUid(uid);
  const isAdmin = user?.role === "administrador";

  if (!isAdmin && creatorId !== uid && !isParticipant) {
    throw new ForbiddenError("Acesso negado.");
  }

  const raw = formatEntityId(doc, { removeV: true, dateToIso: true, deep: true }) as any;

  const participantIds: string[] = (doc.participants ?? []).map(
    (p: any) => p.userId?._id?.toString() ?? p.userId?.toString(),
  );

  const participants: PresentationParticipant[] = (doc.participants ?? []).map((p: any) => {
    const u = p.userId;
    return {
      user: {
        id: u?._id?.toString() ?? u?.toString(),
        name: u?.name ?? "",
        email: u?.email ?? "",
        avatar: u?.avatar,
        role: u?.role ?? "",
      },
      joinedAt: p.joinedAt instanceof Date ? p.joinedAt.toISOString() : String(p.joinedAt),
      canManage: p.canManage ?? false,
    };
  });

  return { ...raw, participantIds, participants } as Presentation;
};

export const listPresentationsService = async (opts: {
  uid: string;
  status?: string;
  page?: number;
  limit?: number;
}): Promise<{ items: CompactPresentation[]; total: number; page: number; limit: number; totalPages: number }> => {
  const page = Math.max(1, opts.page ?? 1);
  const limit = Math.min(100, opts.limit ?? 10);

  const user = await userRepo.findUserByUid(opts.uid);
  const userId = user ? (user._id as Types.ObjectId).toString() : undefined;

  const result = await PresentationRepository.findPaged({
    userId,
    status: opts.status,
    page,
    limit,
  });
  return { ...result, items: result.items.map(toCompact) };
};

export const listAllPresentationsService = async (opts: {
  status?: string;
  page?: number;
  limit?: number;
}): Promise<{ items: CompactPresentation[]; total: number; page: number; limit: number; totalPages: number }> => {
  const page = Math.max(1, opts.page ?? 1);
  const limit = Math.min(100, opts.limit ?? 20);
  const result = await PresentationRepository.findPaged({ status: opts.status, page, limit });
  return { ...result, items: result.items.map(toCompact) };
};

export const updatePresentationService = async (
  uid: string,
  presentationId: string,
  dto: UpdatePresentationInput,
): Promise<Presentation> => {
  if (!Types.ObjectId.isValid(presentationId)) throw new BadRequestError("ID inválido.");

  const doc = await PresentationRepository.findById(presentationId);
  if (!doc || doc.isDeleted) throw new NotFoundError("Apresentação não encontrada.");

  assertCanManage(doc as any, uid);

  const payload: Record<string, unknown> = {};
  if (dto.name !== undefined) payload.name = dto.name;
  if (dto.description !== undefined) payload.description = dto.description;
  if (dto.image !== undefined) payload.image = dto.image;
  if (dto.period !== undefined) {
    payload.period = dto.period
      ? {
          startDate: dto.period.startDate ? new Date(dto.period.startDate) : null,
          endDate: dto.period.endDate ? new Date(dto.period.endDate) : null,
          timezone: dto.period.timezone ?? null,
        }
      : null;
  }

  const updated = await PresentationRepository.updateById(presentationId, payload as any);
  if (!updated) throw new NotFoundError("Apresentação não encontrada.");
  return toPresentation(updated);
};

export const startPresentationService = async (
  uid: string,
  presentationId: string,
): Promise<Presentation> => {
  if (!Types.ObjectId.isValid(presentationId)) throw new BadRequestError("ID inválido.");

  const doc = await PresentationRepository.findById(presentationId);
  if (!doc || doc.isDeleted) throw new NotFoundError("Apresentação não encontrada.");
  if (doc.status !== "draft") throw new ConflictError("Apenas apresentações em rascunho podem ser iniciadas.");

  assertCanManage(doc as any, uid);

  const updated = await PresentationRepository.updateById(presentationId, {
    status: "in_progress",
    startedAt: new Date(),
  } as any);
  if (!updated) throw new NotFoundError("Apresentação não encontrada.");
  return toPresentation(updated);
};

export const finishPresentationService = async (
  uid: string,
  presentationId: string,
): Promise<Presentation> => {
  if (!Types.ObjectId.isValid(presentationId)) throw new BadRequestError("ID inválido.");

  const doc = await PresentationRepository.findById(presentationId);
  if (!doc || doc.isDeleted) throw new NotFoundError("Apresentação não encontrada.");
  if (doc.status !== "in_progress") throw new ConflictError("Apenas apresentações em andamento podem ser encerradas.");

  assertCanManage(doc as any, uid);

  const updated = await PresentationRepository.updateById(presentationId, {
    status: "finished",
    finishedAt: new Date(),
  } as any);
  if (!updated) throw new NotFoundError("Apresentação não encontrada.");
  return toPresentation(updated);
};

export const deletePresentationService = async (
  uid: string,
  presentationId: string,
): Promise<void> => {
  if (!Types.ObjectId.isValid(presentationId)) throw new BadRequestError("ID inválido.");

  const doc = await PresentationRepository.findById(presentationId);
  if (!doc || doc.isDeleted) throw new NotFoundError("Apresentação não encontrada.");

  const creatorId = doc.creatorId?.toString();
  const user = await userRepo.findUserByUid(uid);
  const isAdmin = user?.role === "administrador";

  if (creatorId !== uid && !isAdmin) {
    throw new ForbiddenError("Apenas o criador ou administradores podem excluir a apresentação.");
  }

  await PresentationRepository.softDelete(presentationId);
};

// ============================================================
// PARTICIPANTES
// ============================================================

export const addParticipantService = async (
  uid: string,
  presentationId: string,
  targetUserId: string,
): Promise<Presentation> => {
  if (!Types.ObjectId.isValid(presentationId)) throw new BadRequestError("ID inválido.");
  if (!Types.ObjectId.isValid(targetUserId)) throw new BadRequestError("userId inválido.");

  const doc = await PresentationRepository.findById(presentationId);
  if (!doc || doc.isDeleted) throw new NotFoundError("Apresentação não encontrada.");

  assertCanManage(doc as any, uid);

  const alreadyIn = doc.participants?.some(
    (p) => p.userId?.toString() === targetUserId,
  );
  if (alreadyIn) throw new ConflictError("Usuário já é participante.");

  const targetUser = await userRepo.findUserById(targetUserId);
  if (!targetUser || targetUser.isDeleted) throw new NotFoundError("Usuário não encontrado.");
  if (targetUser.status !== "active") throw new BadRequestError("Usuário não está ativo.");

  const canManage = MANAGE_ROLES.includes(targetUser.role as (typeof MANAGE_ROLES)[number]);

  const updated = await PresentationRepository.addParticipant(presentationId, {
    userId: targetUser._id as Types.ObjectId,
    joinedAt: new Date(),
    canManage,
  });
  if (!updated) throw new NotFoundError("Apresentação não encontrada.");
  return toPresentation(updated);
};

export const removeParticipantService = async (
  uid: string,
  presentationId: string,
  targetUserId: string,
): Promise<Presentation> => {
  if (!Types.ObjectId.isValid(presentationId)) throw new BadRequestError("ID inválido.");
  if (!Types.ObjectId.isValid(targetUserId)) throw new BadRequestError("userId inválido.");

  const doc = await PresentationRepository.findById(presentationId);
  if (!doc || doc.isDeleted) throw new NotFoundError("Apresentação não encontrada.");

  assertCanManage(doc as any, uid);

  const creatorId = doc.creatorId?.toString();
  if (targetUserId === creatorId) {
    throw new ForbiddenError("O criador não pode ser removido da apresentação.");
  }

  const updated = await PresentationRepository.removeParticipant(presentationId, targetUserId);
  if (!updated) throw new NotFoundError("Apresentação não encontrada.");
  return toPresentation(updated);
};

export const PresentationService = {
  createPresentationService,
  getPresentationByIdService,
  listPresentationsService,
  listAllPresentationsService,
  updatePresentationService,
  startPresentationService,
  finishPresentationService,
  deletePresentationService,
  addParticipantService,
  removeParticipantService,
};
