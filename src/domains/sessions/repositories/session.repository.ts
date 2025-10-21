import { StoredUserSession, UserSessionData } from "@app-types/user/session.types";
import { UserSessionModel } from "../models/session.model";

/**
 * Cria uma nova sessão
 */
export const createUserSession = async (sessionData: UserSessionData): Promise<StoredUserSession> => {
  const session = await new UserSessionModel(sessionData).save();
  return {
    ...session.toObject(),
    _id: session._id.toString(),
  };
};

/**
 * Busca sessões ativas por uid (não revogadas)
 */
export const findActiveUserSessionsByUid = async (uid: string): Promise<StoredUserSession[]> => {
  const sessions = await UserSessionModel.find({ uid, isRevoked: false }).lean();
  return sessions.map((s) => ({
    ...s,
    _id: s._id.toString(),
  }));
};

/**
 * Busca uma sessão por ID
 */
export const findUserSessionBySessionId = async (sessionId: string): Promise<StoredUserSession | null> => {
  const session = await UserSessionModel.findOne({ sessionId }).lean();
  return session ? { ...session, _id: session._id.toString() } : null;
};

/**
 * Revoga uma sessão específica
 */
export const revokeUserSessionById = async (sessionId: string): Promise<StoredUserSession | null> => {
  const updated = await UserSessionModel.findOneAndUpdate(
    { sessionId },
    { $set: { isRevoked: true } },
    { new: true }
  ).lean();

  return updated ? { ...updated, _id: updated._id.toString() } : null;
};

/**
 * Revoga todas as sessões de um usuário, exceto a atual
 */
export const revokeAllOtherSessions = async (
  uid: string,
  currentSessionId: string
): Promise<{ modifiedCount: number }> => {
  const result = await UserSessionModel.updateMany(
    { uid, sessionId: { $ne: currentSessionId } },
    { $set: { isRevoked: true } }
  );
  return { modifiedCount: result.modifiedCount };
};

/**
 * Atualiza o lastAccess de uma sessão
 */
export const updateSessionLastAccess = async (
  sessionId: string,
  date: Date = new Date()
): Promise<StoredUserSession | null> => {
  const updated = await UserSessionModel.findOneAndUpdate(
    { sessionId },
    { $set: { lastAccess: date } },
    { new: true }
  ).lean();

  return updated ? { ...updated, _id: updated._id.toString() } : null;
};