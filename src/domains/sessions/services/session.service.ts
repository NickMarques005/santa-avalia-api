import * as sessionRepository from "../repositories/session.repository";
import { UnauthorizedError } from "@utils/errors";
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

  async revokeSession(uid: string, sessionId: string) {
    const session = await sessionRepository.findUserSessionBySessionId(
      sessionId
    );
    if (!session || session.uid !== uid) {
      throw new UnauthorizedError(
        "Você não tem permissão para revogar essa sessão."
      );
    }

    const sessions = await sessionRepository.revokeUserSessionById(sessionId);

    if(!sessions) {
      return null;
    }

    return formatUserSession(session);
  },

  async revokeAllOtherSessions(uid: string, currentSessionId: string) {
    return await sessionRepository.revokeAllOtherSessions(
      uid,
      currentSessionId
    );
  },
};
