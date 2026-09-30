import { Types } from "mongoose";
import { UnauthorizedError } from "@utils/errors";
import { resolveUserObjectId } from "@utils/helpers/user/resolveUserObjectId.helper";
import {
  CategoryPreferences,
  ChannelPreferences,
  DeliveryChannels,
  NOTIFICATION_CATEGORIES,
  NOTIFICATION_CHANNELS,
  NotificationCategory,
  NotificationChannel,
} from "@app-types/features/notification/notification.preferences.types";
import {
  DEFAULT_CATEGORY_PREFERENCES,
  NOTIFICATION_POLICY,
  NotificationTrigger,
  TriggerPolicy,
} from "@domains/notifications/policy/notificationPolicy";
import { findByUserId, getOrCreate, updatePartial } from "../repositories/notificationPreference.repository";
import { UpdateNotificationPreferencesInput } from "../dtos/notificationPreference.dto";

export type NotificationPreferencesResponse = {
  pushEnabled: boolean;
  categories: CategoryPreferences;
};

type StoredPreferences = {
  pushEnabled?: boolean;
  categories?: Partial<Record<NotificationCategory, Partial<ChannelPreferences>>>;
};

/** Documentos antigos (sem categoria nova) e usuários sem documento caem nos defaults — nunca `undefined`. */
const mergeWithDefaults = (stored?: StoredPreferences | null): NotificationPreferencesResponse => {
  const categories = Object.fromEntries(
    NOTIFICATION_CATEGORIES.map((category) => [
      category,
      { ...DEFAULT_CATEGORY_PREFERENCES[category], ...(stored?.categories?.[category] ?? {}) },
    ]),
  ) as CategoryPreferences;

  return { pushEnabled: stored?.pushEnabled ?? true, categories };
};

const resolveOrThrow = async (uid?: string | null) => {
  const userId = await resolveUserObjectId(uid);
  if (!userId) throw new UnauthorizedError("Sessão expirada. Faça login novamente.");
  return userId;
};

/** Converte o patch aninhado em caminhos pontuados — atualiza só o que mudou. */
const toFlatUpdates = (input: UpdateNotificationPreferencesInput): Record<string, boolean> => {
  const flat: Record<string, boolean> = {};
  if (input.pushEnabled !== undefined) flat.pushEnabled = input.pushEnabled;

  for (const category of NOTIFICATION_CATEGORIES) {
    const patch = input.categories?.[category];
    if (!patch) continue;

    for (const channel of NOTIFICATION_CHANNELS) {
      const value = patch[channel];
      if (value === undefined) continue;
      // Conta/segurança: o in-app não pode ser desligado.
      if (category === "account" && channel === "inApp") continue;
      flat[`categories.${category}.${channel}`] = value;
    }
  }

  return flat;
};

/** GET — auto-provisiona com os defaults se o usuário ainda não tiver preferências. */
export const getNotificationPreferencesService = async (uid?: string | null): Promise<NotificationPreferencesResponse> => {
  const userId = await resolveOrThrow(uid);
  return mergeWithDefaults(await getOrCreate(userId));
};

export const updateNotificationPreferencesService = async (
  uid: string | null | undefined,
  updates: UpdateNotificationPreferencesInput,
): Promise<NotificationPreferencesResponse> => {
  const userId = await resolveOrThrow(uid);
  const flat = toFlatUpdates(updates);
  const doc = Object.keys(flat).length > 0 ? await updatePartial(userId, flat) : await getOrCreate(userId);
  return mergeWithDefaults(doc);
};

/**
 * Decisão final de canais para UM destinatário: política do gatilho ∩ preferências do usuário.
 * Usado pelo worker de notificações (ponto único) e pelos call sites que enviam e-mail próprio.
 * Lê sem criar documento (caminho quente) — sem preferências salvas valem os defaults.
 */
export const resolveDeliveryChannels = async (
  userId: string | Types.ObjectId,
  trigger: NotificationTrigger,
): Promise<DeliveryChannels> => {
  const policy: TriggerPolicy = NOTIFICATION_POLICY[trigger];

  // Falha ao ler preferências NÃO pode derrubar o fluxo de negócio que notifica (convite, solicitação...):
  // cai nos defaults da política (comportamento anterior às preferências) e registra o erro.
  let stored: StoredPreferences | null = null;
  try {
    if (Types.ObjectId.isValid(userId)) stored = await findByUserId(new Types.ObjectId(userId));
  } catch (error) {
    console.error("(notificationPreference) Falha ao ler preferências, usando defaults:", error);
  }
  const prefs = mergeWithDefaults(stored);
  const category = prefs.categories[policy.category];
  const allowed = new Set<NotificationChannel>(policy.channels);

  const inApp = allowed.has("inApp") && (policy.inAppRequired === true || category.inApp);
  // Toda push tem registro in-app (inbox = fonte da verdade): sem in-app não há push.
  const push = inApp && allowed.has("push") && prefs.pushEnabled && category.push;
  const email = allowed.has("email") && category.email;

  return { inApp, push, email };
};
