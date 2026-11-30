import mongoose, { Schema, Model } from "mongoose";
import { UserActivityDocument } from "@domains/activities/models/userActivity.model.types";

const ActivityActorSchema = new Schema(
  {
    id: { type: String, required: true },
    name: { type: String, required: true },
    username: { type: String, default: null },
    avatarUrl: { type: String, default: null },
  },
  { _id: false },
);

const UserActivityEntitySchema = new Schema(
  {
    type: { type: String, required: true },
    label: { type: String, default: null },
    avatarUrl: { type: String, default: null },
  },
  { _id: false },
);

// UserActivity é fato histórico imutável (exceto `isRead`) — 1 dono/leitor, sem lifecycle/audit plugins.
const UserActivitySchema = new Schema<UserActivityDocument>(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    message: { type: String, required: true },
    actor: { type: ActivityActorSchema, default: null },
    severity: { type: String, enum: ["info", "warning", "critical"], required: true },
    entity: { type: UserActivityEntitySchema, required: true },
    activityType: { type: String, enum: ["user"], required: true, default: "user" },
    kind: { type: String, required: true },
    isRead: { type: Boolean, required: true, default: false },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

UserActivitySchema.index({ userId: 1, createdAt: -1 });
UserActivitySchema.index({ userId: 1, isRead: 1 });

export const UserActivityModel: Model<UserActivityDocument> = mongoose.model<UserActivityDocument>(
  "User_Activity",
  UserActivitySchema,
);
