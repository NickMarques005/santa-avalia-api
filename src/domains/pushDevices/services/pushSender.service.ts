import { Types } from "mongoose";
import type { MulticastMessage } from "firebase-admin/messaging";
import { firebaseMessaging } from "@resources/firebase";
import {
  deactivateTokens,
  incrementFailure,
  listActiveByUser,
  markSuccess,
} from "../repositories/pushDevice.repository";

// Assets servidos pelo front (public/pwa) — ver manifest + service worker.
const PUSH_ICON_PATH = "/pwa/icon-192.png";
const PUSH_BADGE_PATH = "/pwa/badge-72.png";
// Rota do front que resolve o destino com `resolveNotificationRoute` (fonte única
// da lógica de roteamento — o back não replica o mapa tipo → rota).
const NOTIFICATION_OPEN_PATH = "/app/notificacoes/abrir";

// Limite do FCM para sendEachForMulticast.
const MULTICAST_CHUNK_SIZE = 500;
const DEFAULT_TTL_SECONDS = 24 * 60 * 60;

/** Token não existe mais no FCM — só estes códigos justificam desativar o dispositivo. */
const PERMANENT_TOKEN_ERRORS = new Set([
  "messaging/registration-token-not-registered",
  "messaging/invalid-registration-token",
]);

/**
 * `invalid-argument` normalmente é payload malformado (não é culpa do token) —
 * desativar por causa dele derrubaria TODOS os dispositivos do usuário. Falha
 * sem retry e sem desativar.
 */
const NON_RETRYABLE_ERRORS = new Set(["messaging/invalid-argument", "messaging/invalid-payload"]);

export type PushPayload = {
  title: string;
  body?: string;
  /** Vincula a push ao registro in-app (fonte da verdade) e monta o link de clique. */
  notificationId?: string;
  type?: string;
  subType?: string;
  /** Mesma tag substitui a notificação anterior no navegador (lembretes repetidos, retries). */
  tag?: string;
  /** `high` só para P0 (sensível ao tempo). */
  priority?: "high" | "normal";
  /** Lembretes devem ter TTL curto — não entregar "falta 1h" horas depois. */
  ttlSeconds?: number;
  /** URL absoluta de clique; default = rota `abrir` do front para o notificationId. */
  link?: string;
  data?: Record<string, string | undefined>;
};

export type PushSendResult = {
  attempted: number;
  sent: number;
  failed: number;
  deactivated: number;
  /** Falhas que valem retry (indisponibilidade/quota do FCM). */
  transientFailures: number;
};

const frontBaseUrl = () => (process.env.FRONTEND_BASE_URL ?? "").replace(/\/+$/, "");

export const buildNotificationOpenLink = (notificationId: string) =>
  `${frontBaseUrl()}${NOTIFICATION_OPEN_PATH}/${notificationId}`;

const toStringData = (raw: Record<string, string | undefined>): Record<string, string> =>
  Object.fromEntries(Object.entries(raw).filter((entry): entry is [string, string] => typeof entry[1] === "string"));

const chunk = <T>(items: T[], size: number): T[][] => {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
};

const buildMessage = (tokens: string[], payload: PushPayload): MulticastMessage => {
  const base = frontBaseUrl();
  const link = payload.link ?? (payload.notificationId ? buildNotificationOpenLink(payload.notificationId) : `${base}/`);
  const priority = payload.priority ?? "normal";

  return {
    tokens,
    data: toStringData({
      notificationId: payload.notificationId,
      type: payload.type,
      subType: payload.subType,
      url: link,
      ...payload.data,
    }),
    webpush: {
      headers: {
        TTL: String(payload.ttlSeconds ?? DEFAULT_TTL_SECONDS),
        Urgency: priority === "high" ? "high" : "normal",
      },
      // `notification` (não data-only): em background o SDK do FCM exibe sozinho e abre
      // `fcmOptions.link` no clique; em foreground cai no onMessage do app (toast in-app).
      notification: {
        title: payload.title,
        body: payload.body,
        icon: `${base}${PUSH_ICON_PATH}`,
        badge: `${base}${PUSH_BADGE_PATH}`,
        tag: payload.tag ?? payload.notificationId,
      },
      fcmOptions: { link },
    },
  };
};

/**
 * Envia Web Push a todos os dispositivos ativos do usuário. Nunca lança por
 * falha de entrega — devolve o resumo (o worker decide se vale retry). Tokens
 * comprovadamente mortos são desativados aqui mesmo.
 */
export const sendPushToUser = async (
  userId: Types.ObjectId | string,
  payload: PushPayload,
  options: { dryRun?: boolean } = {},
): Promise<PushSendResult> => {
  const result: PushSendResult = { attempted: 0, sent: 0, failed: 0, deactivated: 0, transientFailures: 0 };

  const devices = await listActiveByUser(new Types.ObjectId(userId));
  const tokens = devices.map((device) => device.token);
  if (tokens.length === 0) return result;

  const messaging = firebaseMessaging();

  for (const tokenChunk of chunk(tokens, MULTICAST_CHUNK_SIZE)) {
    const response = await messaging.sendEachForMulticast(buildMessage(tokenChunk, payload), options.dryRun);
    result.attempted += tokenChunk.length;

    const succeeded: string[] = [];
    const dead: string[] = [];
    const transient: string[] = [];

    response.responses.forEach((res, index) => {
      const token = tokenChunk[index];
      if (res.success) {
        succeeded.push(token);
        return;
      }

      const code = res.error?.code ?? "unknown";
      if (PERMANENT_TOKEN_ERRORS.has(code)) {
        dead.push(token);
      } else if (NON_RETRYABLE_ERRORS.has(code)) {
        console.error(`(push) Payload rejeitado pelo FCM (${code}): ${res.error?.message}`);
      } else {
        transient.push(token);
        console.error(`(push) Falha transitória no FCM (${code}): ${res.error?.message}`);
      }
    });

    result.sent += succeeded.length;
    result.failed += tokenChunk.length - succeeded.length;
    result.deactivated += dead.length;
    result.transientFailures += transient.length;

    if (!options.dryRun) {
      await Promise.all([markSuccess(succeeded), deactivateTokens(dead), incrementFailure(transient)]);
    }
  }

  return result;
};
