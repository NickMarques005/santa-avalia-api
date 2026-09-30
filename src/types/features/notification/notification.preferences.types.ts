// Categorias exibidas na matriz de preferências do usuário (categoria × canal).
export const NOTIFICATION_CATEGORIES = ["event", "invitation", "evaluation", "results", "task", "account"] as const;
export type NotificationCategory = (typeof NOTIFICATION_CATEGORIES)[number];

// inApp = sino/inbox (fonte da verdade) · push = Web Push (FCM) · email = Brevo
export const NOTIFICATION_CHANNELS = ["inApp", "push", "email"] as const;
export type NotificationChannel = (typeof NOTIFICATION_CHANNELS)[number];

/**
 * P0 crítico (sensível ao tempo/mudança material) · P1 importante · P2 informativo ·
 * P3 agregável (nunca push). Guia o TTL/urgência do push e a decisão de canais padrão.
 */
export type NotificationPriority = "P0" | "P1" | "P2" | "P3";

export type ChannelPreferences = Record<NotificationChannel, boolean>;
export type CategoryPreferences = Record<NotificationCategory, ChannelPreferences>;

/** Decisão final de entrega para UM destinatário (política ∩ preferências). */
export type DeliveryChannels = ChannelPreferences;
