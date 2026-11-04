
import { FormattedUserSession, StoredUserSession, UserSessionData } from "@app-types/user/session.types";
import { parseSessionDevice } from "../../session/parseUserAgent"; // vamos criar já

export function formatUserSession(
  session: StoredUserSession,
  currentSessionId?: string
): FormattedUserSession {
  return {
    id: session._id,
    sessionId: session.sessionId,
    signedIn: session.createdAt ?? session.lastAccess, // fallback se não tiver createdAt
    lastAccess: session.lastAccess,
    expiresAt: session.expiresAt,
    isCurrent: session.sessionId === currentSessionId,
    ...parseSessionDevice(session.userAgent),
    deviceLocation: session.deviceLocation, // ausente quando o IP não foi localizado: o front decide o texto
    ipAddress: session.ipAddress
  };
}