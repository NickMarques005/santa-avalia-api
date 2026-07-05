import { Schema, model, Model } from "mongoose";
import { RequestDocument } from "../types/request.local.types";

const RequestSchema = new Schema<RequestDocument>(
  {
    type: {
      type: String,
      enum: [
        "account_validation",
        "account_reactivation",
        "role_change",
        "event_access",
        "project_evaluation",
      ],
      required: true,
    },
    status: {
      type: String,
      enum: ["pending", "approved", "rejected", "expired"],
      default: "pending",
      required: true,
    },
    priority: {
      type: String,
      enum: ["low", "medium", "high", "urgent"],
      default: "medium",
      required: true,
    },
    priorityOrder: { type: Number, default: 2 },
    requesterId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    requesterName: { type: String, default: "" },
    title: { type: String, required: true },
    message: { type: String, required: true },
    requestedRole: { type: String },
    eventId: { type: String },
    eventTitle: { type: String },
    projectId: { type: String },
    projectTitle: { type: String },
    formId: { type: String },
    formTitle: { type: String },
    expiresAt: { type: Date },
    reviewedAt: { type: Date },
    reviewedById: { type: Schema.Types.ObjectId, ref: "User" },
    rejectionReason: { type: String },
  },
  { timestamps: true },
);

RequestSchema.index({ requesterName: 1 });
RequestSchema.index({ priorityOrder: -1 });
RequestSchema.index({ title: "text", requesterName: "text" });

export const RequestModel: Model<RequestDocument> = model<RequestDocument>(
  "Request",
  RequestSchema,
);
