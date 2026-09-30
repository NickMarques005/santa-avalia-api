import { UnauthorizedError, NotFoundError, TooManyRequestsError } from "@utils/errors";
import { resolveUserObjectId } from "@utils/helpers/user/resolveUserObjectId.helper";
import { parseUserAgent } from "@utils/session/parseUserAgent";
import { getRedisDatabase } from "@resources/database/redis/redis.connection";
import {
  deleteByIdForUser,
  deleteByTokenForUser,
  listByUser,
  upsertDevice,
} from "../repositories/pushDevice.repository";
import { PushDeviceResponse } from "../dtos/pushDevice.dto";
import { PushSendResult, sendPushToUser } from "./pushSender.service";

const TEST_PUSH_COOLDOWN_SECONDS = 30;

const resolveOrThrow = async (uid?: string | null) => {
  const userId = await resolveUserObjectId(uid);
  if (!userId) throw new UnauthorizedError("Sessão expirada. Faça login novamente.");
  return userId;
};

// Nunca devolve o token: ele é a "chave" de entrega e não precisa voltar ao cliente.
const toResponse = (doc: {
  _id: unknown;
  deviceName: string;
  deviceType: "desktop" | "mobile";
  lastSeenAt: Date;
  createdAt: Date;
}): PushDeviceResponse => ({
  id: String(doc._id),
  deviceName: doc.deviceName,
  deviceType: doc.deviceType,
  lastSeenAt: doc.lastSeenAt,
  createdAt: doc.createdAt,
});

/** Idempotente por token; reatribui o dono se o token era de outro usuário no mesmo navegador. */
export const registerPushDeviceService = async (
  uid: string | null | undefined,
  token: string,
  userAgent: string,
): Promise<PushDeviceResponse> => {
  const userId = await resolveOrThrow(uid);
  const { deviceName, deviceType } = parseUserAgent(userAgent);
  const doc = await upsertDevice({ userId, token, deviceName, deviceType, userAgent });
  return toResponse(doc);
};

export const listPushDevicesService = async (uid?: string | null): Promise<PushDeviceResponse[]> => {
  const userId = await resolveOrThrow(uid);
  const docs = await listByUser(userId);
  return docs.map(toResponse);
};

export const removePushDeviceService = async (uid: string | null | undefined, id: string): Promise<void> => {
  const userId = await resolveOrThrow(uid);
  const removed = await deleteByIdForUser(id, userId);
  if (!removed) throw new NotFoundError("Dispositivo não encontrado.");
};

/** Usado no sign-out do front, que só conhece o token (não o id do documento). */
export const removePushDeviceByTokenService = async (uid: string | null | undefined, token: string): Promise<void> => {
  const userId = await resolveOrThrow(uid);
  await deleteByTokenForUser(token, userId);
};

/**
 * Push de teste para os dispositivos do próprio usuário — devolve o resumo por
 * envio (útil no card "Neste dispositivo"). Cooldown em Redis: push é um canal
 * que interrompe, então não pode virar spam por clique repetido.
 */
export const sendTestPushService = async (uid?: string | null): Promise<PushSendResult> => {
  const userId = await resolveOrThrow(uid);

  const acquired = await getRedisDatabase().set(
    `push-test:${userId.toString()}`,
    "1",
    "EX",
    TEST_PUSH_COOLDOWN_SECONDS,
    "NX",
  );
  if (!acquired) {
    throw new TooManyRequestsError(
      `Aguarde ${TEST_PUSH_COOLDOWN_SECONDS} segundos para enviar outra notificação de teste.`,
    );
  }

  return sendPushToUser(userId, {
    title: "Notificações ativadas ✅",
    body: "Você receberá avisos importantes do Santa Avalia neste dispositivo.",
    type: "test",
    tag: "push-test",
    ttlSeconds: 60,
  });
};
