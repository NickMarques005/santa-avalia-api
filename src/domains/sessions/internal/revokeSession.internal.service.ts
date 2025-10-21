import { revokeUserSessionById } from "../repositories/session.repository";


/**
 * Revoga uma sessão específica diretamente pelo backend.
 */
export const revokeSessionInternal = async (sessionId: string) => {
  await revokeUserSessionById(sessionId);
};