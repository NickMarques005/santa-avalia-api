
import { FormattedUserSession, StoredUserSession, UserSessionData } from "@app-types/user/session.types";
import { parseUserAgent } from "../../session/parseUserAgent"; // vamos criar já

export function formatUserSession(
  session: StoredUserSession,
  currentSessionId?: string
): FormattedUserSession {
  const { deviceName, deviceType } = parseUserAgent(session.userAgent);

  return {
    id: session._id,
    sessionId: session.sessionId,
    signedIn: session.createdAt ?? session.lastAccess, // fallback se não tiver createdAt
    lastAccess: session.lastAccess,
    isCurrent: session.sessionId === currentSessionId,
    isRevoked: session.isRevoked,
    deviceType,
    deviceName,
    deviceLocation: session.deviceLocation ?? "Localização desconhecida",
    ipAddress: session.ipAddress
  };
}