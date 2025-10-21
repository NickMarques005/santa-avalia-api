import { updateSessionLastAccess } from "../repositories/session.repository";

/**
 * Atualiza o campo lastAccess de uma sessão ativa.
 */
export const updateSessionActivity = async (
  sessionId: string
): Promise<void> => {
  await updateSessionLastAccess(sessionId, new Date());
};