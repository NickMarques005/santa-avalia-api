import { Types } from "mongoose";
import { BadRequestError, ForbiddenError, NotFoundError } from "@utils/errors";
import { PresentationRepository } from "../repositories/presentation.repository";
import * as userRepo from "@domains/users/repositories/user.repository";

export type PresentationAccessLevel = "view" | "manage";

/**
 * Carrega a apresentação e confere o acesso do autor da requisição.
 * O `uid` dos controllers é o uid do Firebase, mas `creatorId`/`participants.userId`
 * guardam o `_id` do User — por isso resolve o User antes de comparar.
 * - view: participante, criador ou administrador.
 * - manage: criador, participante com `canManage` ou administrador.
 */
export const loadPresentationForActor = async (
  uid: string,
  presentationId: string,
  level: PresentationAccessLevel,
) => {
  if (!Types.ObjectId.isValid(presentationId)) throw new BadRequestError("ID inválido.");

  const [doc, user] = await Promise.all([
    PresentationRepository.findById(presentationId),
    userRepo.findUserByUid(uid),
  ]);
  if (!doc || doc.isDeleted) throw new NotFoundError("Apresentação não encontrada.");
  if (!user) throw new ForbiddenError("Acesso negado.");

  const userId = String(user._id);
  const isAdmin = user.role === "administrador";
  const isCreator = String(doc.creatorId) === userId;
  const participant = doc.participants?.find((p) => String(p.userId) === userId);
  const canManage = isAdmin || isCreator || !!participant?.canManage;

  if (level === "manage" && !canManage) {
    throw new ForbiddenError("Você não tem permissão para esta ação.");
  }
  if (level === "view" && !canManage && !participant) {
    throw new ForbiddenError("Acesso negado.");
  }

  return { doc, userId, isAdmin, isCreator, canManage };
};
