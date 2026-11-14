import { v4 as uuidv4 } from "uuid";
import { createUserSession, deleteUserSession } from "../repositories/session.repository";
import { UserSessionData } from "@app-types/user/session.types";
import geoip from "geoip-lite";
import { recordLogin } from "@domains/admin/services/usageRecorder.service";

/**
 * Cria uma nova sessão com base nos dados da requisição
 */
export const addSessionInternal = async ({
  uid,
  ipAddress,
  userAgent,
  expiresIn,
  previousSessionId,
}: {
  uid: string;
  ipAddress: string;
  userAgent: string;
  expiresIn: number; // ms — mesma duração do cookie de sessão
  previousSessionId?: unknown; // cookie __sessionId do mesmo navegador: o novo login substitui a sessão anterior
}): Promise<string> => {
  const sessionId = uuidv4();

  // Tenta localizar o IP, mas sem quebrar caso não consiga
  let location: string | undefined = undefined;
  const geo = geoip.lookup(ipAddress);

  if (geo) {
    const city = geo.city || "";
    const region = geo.region || "";
    const country = geo.country || "";
    location = [city, region, country].filter(Boolean).join(", ");
  }

  const sessionData: UserSessionData = {
    uid,
    sessionId,
    ipAddress,
    userAgent,
    deviceLocation: location,
    lastAccess: new Date(),
    expiresAt: new Date(Date.now() + expiresIn),
  };

  await Promise.all([deleteUserSession(uid, previousSessionId), createUserSession(sessionData)]);
  recordLogin(uid);
  return sessionId;
};
