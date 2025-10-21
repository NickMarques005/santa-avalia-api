import * as userRepo from "@domains/users/repositories/user.repository";
import { Types } from "mongoose";

/**
 * Tenta resolver um identificador de usuário (string|ObjectId) para um ObjectId do usuário persistido.
 * - Se input já for um ObjectId string válida -> retorna new Types.ObjectId(input)
 * - Se input for ObjectId instance -> retorna input
 * - Se input for uid (string) -> tenta userRepo.findUserByUid(uid) e retorna _id
 * - Se input for username -> tenta userRepo.findUserByUsername(username) e retorna _id
 * - Se não conseguir -> retorna null (não lança)
 */
export async function resolveUserToObjectId(input?: string | Types.ObjectId): Promise<Types.ObjectId | null> {
  if (!input && input !== "") return null;

  // if it's already an ObjectId instance
  if (typeof input === "object" && (input as any)._bsontype === "ObjectID") {
    return input as Types.ObjectId;
  }

  const s = String(input ?? "").trim();
  if (!s) return null;

  // If looks like ObjectId -> return ObjectId
  if (Types.ObjectId.isValid(s)) {
    try {
      return new Types.ObjectId(s);
    } catch {
      // defensive
    }
  }

  // Try find by uid
  try {
    const byUid = await userRepo.findUserByUid(s);
    if (byUid && (byUid as any)._id) return (byUid as any)._id;
  } catch {
    /* ignore repo errors here; caller can decide */
  }

  // Try find by username
  try {
    const byUsername = await userRepo.findUserByUsername(s);
    if (byUsername && (byUsername as any)._id) return (byUsername as any)._id;
  } catch {
    /* ignore */
  }

  return null;
}