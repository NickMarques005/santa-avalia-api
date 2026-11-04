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
 * Busca as sessões vivas (cookie ainda válido) de um uid
 */
export const findActiveUserSessionsByUid = async (uid: string): Promise<StoredUserSession[]> => {
  const sessions = await UserSessionModel.find({ uid, expiresAt: { $gt: new Date() } }).lean();
  return sessions.map((s) => ({
    ...s,
    _id: s._id.toString(),
  }));
};

/**
 * Busca a sessão viva de um uid pelo sessionId.
 * `sessionId` vem de cookie: só string entra na query (cookie-parser pode entregar objeto → injeção NoSQL).
 */
export const findLiveSession = async (sessionId: unknown, uid: string): Promise<StoredUserSession | null> => {
  if (typeof sessionId !== "string") return null;
  const session = await UserSessionModel.findOne({ sessionId, uid, expiresAt: { $gt: new Date() } }).lean();
  return session ? { ...session, _id: session._id.toString() } : null;
};

/**
 * Encerra uma sessão do uid (apaga o documento). Idempotente: inexistente/expirada/de outro uid não apaga nada.
 */
export const deleteUserSession = async (uid: string, sessionId: unknown): Promise<void> => {
  if (typeof sessionId !== "string") return;
  await UserSessionModel.deleteOne({ uid, sessionId });
};

/**
 * Encerra todas as sessões do usuário, exceto a atual
 */
export const deleteAllOtherSessions = async (uid: string, currentSessionId: string): Promise<void> => {
  await UserSessionModel.deleteMany({ uid, sessionId: { $ne: currentSessionId } });
};

/**
 * Encerra todas as sessões do usuário (inclui a atual), ex.: troca de senha
 */
export const deleteAllSessionsByUid = async (uid: string): Promise<void> => {
  await UserSessionModel.deleteMany({ uid });
};

/**
 * Atualiza o lastAccess de uma sessão
 */
export const updateSessionLastAccess = (sessionId: string) =>
  UserSessionModel.updateOne({ sessionId }, { $set: { lastAccess: new Date() } });
