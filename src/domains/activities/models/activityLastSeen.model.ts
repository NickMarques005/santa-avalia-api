import mongoose, { Schema, Model } from "mongoose";
import { ActivityLastSeenDocument } from "@domains/activities/models/activityLastSeen.model.types";

// Um documento por (userId, scope, eventId) — cada leitor escreve só no seu
// próprio watermark, nunca no documento de conteúdo (EventActivity).
const ActivityLastSeenSchema = new Schema<ActivityLastSeenDocument>(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    scope: { type: String, enum: ["global", "event"], required: true },
    eventId: { type: Schema.Types.ObjectId, ref: "Academic_Event", default: null },
    lastSeenAt: { type: Date, required: true, default: () => new Date(0) },
    lastSeenActivityId: { type: Schema.Types.ObjectId, default: null },
    unmarkedActivityIds: { type: [String], default: [] },
    readActivityIds: { type: [String], default: [] },
  },
  { timestamps: true },
);

ActivityLastSeenSchema.index({ userId: 1, scope: 1, eventId: 1 }, { unique: true });

export const ActivityLastSeenModel: Model<ActivityLastSeenDocument> = mongoose.model<ActivityLastSeenDocument>(
  "Activity_Last_Seen",
  ActivityLastSeenSchema,
);
