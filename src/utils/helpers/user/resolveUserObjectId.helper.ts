import { Types } from "mongoose";
import * as userRepo from "@domains/users/repositories/user.repository";

/**
 * Resolve um identificador de usuário (Firebase UID, o que req.user.uid
 * sempre carrega) para o ObjectId do documento User — necessário porque
 * createdBy/updatedBy/deletedBy/ownerId são campos ObjectId(ref: "User"),
 * nunca o Firebase UID em si. Aceita também um ObjectId já em string (idempotente).
 */
export const resolveUserObjectId = async (
  userId?: string | null,
): Promise<Types.ObjectId | null> => {
  if (!userId) return null;
  if (Types.ObjectId.isValid(userId)) return new Types.ObjectId(userId);
  const user = await userRepo.findUserByUid(userId);
  return user ? (user._id as Types.ObjectId) : null;
};
