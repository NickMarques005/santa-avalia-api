import { Schema, model, Model, Types } from "mongoose";
import { RequestDocument } from "../types/request.local.types";

const RequestSchema = new Schema<RequestDocument>(
  {
    type: {
      type: String,
      enum: [
        "role_change_request",
        "account_validation",
        "team_join_request",
        "permission_request",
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
    requesterId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    title: { type: String, required: true },
    message: { type: String, required: true },
    requestedRole: { type: String, default: null },
    requestedTeam: { type: String, default: null },
    requestedPermissions: { type: [String], default: [] },
    expiresAt: { type: Date, default: null },
    reviewedAt: { type: Date, default: null },
    reviewedById: { type: String, default: null }, // Firebase UID do admin que revisou
    rejectionReason: { type: String, default: null },
  },
  { timestamps: true },
);

export const RequestModel: Model<RequestDocument> = model<RequestDocument>(
  "Request",
  RequestSchema,
);
