import { Document, Types } from "mongoose";
import type { CategoryPreferences } from "@app-types/features/notification/notification.preferences.types";

/**
 * Preferências de notificação do usuário — um documento por usuário, auto-provisionado via
 * upsert (ver repository). A matriz só DESLIGA canais dentro do que a política permite
 * (`notificationPolicy.ts`); `pushEnabled` é a chave geral do Web Push.
 */
export interface INotificationPreference {
  userId: Types.ObjectId;
  /** Chave geral: false = nenhuma push, independente da matriz. */
  pushEnabled: boolean;
  categories: CategoryPreferences;
}

export type NotificationPreferenceDocument = INotificationPreference & Document<Types.ObjectId>;
