import { findLiveSession, updateSessionLastAccess } from "../repositories/session.repository";

const TOUCH_INTERVAL_MS = 5 * 60 * 1000;

/**
 * Sessão viva (cookie `__sessionId` existente, do uid e não expirada) ou null.
 * Aproveita a leitura para renovar `lastAccess`, no máximo 1 escrita a cada 5 min por sessão.
 */
export const resolveLiveSession = async (sessionId: unknown, uid: string) => {
  const session = await findLiveSession(sessionId, uid);
  if (session && Date.now() - session.lastAccess.getTime() > TOUCH_INTERVAL_MS) {
    updateSessionLastAccess(session.sessionId).catch((err) => console.error("Erro ao atualizar lastAccess da sessão:", err));
  }
  return session;
};
