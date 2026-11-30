import mongoose, { Schema, Model } from "mongoose";
import { AppActivityDocument } from "@domains/activities/models/appActivity.model.types";

const AppActivityEntitySchema = new Schema(
  {
    type: { type: String, required: true },
    label: { type: String, default: null },
    avatarUrl: { type: String, default: null },
  },
  { _id: false },
);

// AppActivity é fato histórico imutável, broadcast — sem userId, sem lifecycle/audit plugins.
const AppActivitySchema = new Schema<AppActivityDocument>(
  {
    message: { type: String, required: true },
    severity: { type: String, enum: ["info", "warning", "critical"], required: true },
    entity: { type: AppActivityEntitySchema, required: true },
    activityType: { type: String, enum: ["app"], required: true, default: "app" },
    kind: { type: String, required: true },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

AppActivitySchema.index({ createdAt: -1 });

export const AppActivityModel: Model<AppActivityDocument> = mongoose.model<AppActivityDocument>(
  "App_Activity",
  AppActivitySchema,
);
