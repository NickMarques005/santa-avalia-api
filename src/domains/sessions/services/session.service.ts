import * as sessionRepository from "../repositories/session.repository";
import { ForbiddenError, UnauthorizedError } from "@utils/errors";
import { formatUserSession } from "@utils/helpers/format/formatUserSession.helper";

export const sessionService = {
  async getUserSessions(uid?: string, currentSessionId?: string) {
    if (!uid) {
      throw new UnauthorizedError("Sessão expirada. Faça login novamente.");
    }

    const sessions = await sessionRepository.findActiveUserSessionsByUid(uid);

    return sessions.map((session) =>
      formatUserSession(session, currentSessionId)
    );
  },

  // A sessão atual só termina pelo logout: encerrá-la aqui deixaria o próprio dispositivo deslogado sem aviso.
  async revokeSession(uid: string, sessionId: string, currentSessionId?: string) {
    if (sessionId === currentSessionId) {
      throw new ForbiddenError("A sessão atual não pode ser encerrada por aqui. Use Sair.");
    }
    await sessionRepository.deleteUserSession(uid, sessionId);
  },

  revokeAllOtherSessions: sessionRepository.deleteAllOtherSessions,
};
