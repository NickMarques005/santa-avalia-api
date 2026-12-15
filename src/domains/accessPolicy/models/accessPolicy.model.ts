import mongoose, { Schema, Model } from "mongoose";
import { APP_ROLE_KEYS } from "@app-types/user/role.types";
import { AccessPolicyDocument } from "./accessPolicy.model.types";

// Documento único, auto-provisionado via upsert (ver repository).
const AccessPolicySchema = new Schema<AccessPolicyDocument>(
  {
    key: { type: String, required: true, default: "auth_access_policy" },
    extraDomains: { type: [String], default: [] },
    signUpRequired: { type: [{ type: String, enum: [...APP_ROLE_KEYS] }], default: [] },
    signInRequired: { type: [{ type: String, enum: [...APP_ROLE_KEYS] }], default: [] },
    approvalRequired: { type: [{ type: String, enum: [...APP_ROLE_KEYS] }], default: ["administrador"] },
    updatedBy: { type: String, default: null },
  },
  { timestamps: true },
);

AccessPolicySchema.index({ key: 1 }, { unique: true });

export const AccessPolicyModel: Model<AccessPolicyDocument> =
  mongoose.model<AccessPolicyDocument>("Access_Policy", AccessPolicySchema);
