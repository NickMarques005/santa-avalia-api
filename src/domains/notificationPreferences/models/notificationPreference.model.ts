import mongoose, { Schema, Model } from "mongoose";
import { NotificationPreferenceDocument } from "@domains/notificationPreferences/models/notificationPreference.model.types";
import {
  ChannelPreferences,
  NOTIFICATION_CATEGORIES,
} from "@app-types/features/notification/notification.preferences.types";
import { DEFAULT_CATEGORY_PREFERENCES } from "@domains/notifications/policy/notificationPolicy";

const channelPreferencesShape = (defaults: ChannelPreferences) => ({
  inApp: { type: Boolean, default: defaults.inApp },
  push: { type: Boolean, default: defaults.push },
  email: { type: Boolean, default: defaults.email },
});

// Um documento por usuário — auto-provisionado via upsert (ver repository), nunca criado por endpoint próprio.
const NotificationPreferenceSchema = new Schema<NotificationPreferenceDocument>(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    pushEnabled: { type: Boolean, required: true, default: true },
    categories: Object.fromEntries(
      NOTIFICATION_CATEGORIES.map((category) => [
        category,
        channelPreferencesShape(DEFAULT_CATEGORY_PREFERENCES[category]),
      ]),
    ),
  },
  { timestamps: true },
);

NotificationPreferenceSchema.index({ userId: 1 }, { unique: true });

export const NotificationPreferenceModel: Model<NotificationPreferenceDocument> =
  mongoose.model<NotificationPreferenceDocument>("Notification_Preferences", NotificationPreferenceSchema);
