import { v4 as uuidv4 } from "uuid";
import { createUserSession } from "../repositories/session.repository";
import { UserSessionData } from "@app-types/user/session.types";
import geoip from "geoip-lite";

/**
 * Cria uma nova sessão com base nos dados da requisição
 */
export const addSessionInternal = async ({
  uid,
  ipAddress,
  userAgent,
}: {
  uid: string;
  ipAddress: string;
  userAgent: string;
}): Promise<string> => {
  const sessionId = uuidv4();

  // Tenta localizar o IP, mas sem quebrar caso não consiga
  let location: string | undefined = undefined;
  const geo = geoip.lookup(ipAddress);

  console.log("objeto para localizar dispositivo: ", geo);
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
    isRevoked: false,
  };

  await createUserSession(sessionData);
  return sessionId;
};
