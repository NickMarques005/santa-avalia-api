import { Model, Schema, model } from "mongoose";
import { UserSessionDocument } from "@app-types/models/session.model.types";

const UserSessionSchema = new Schema<UserSessionDocument>(
  {
    uid: { type: String, required: true }, // Firebase UID do usuário
    sessionId: { type: String, required: true, unique: true }, // UUID único por sessão
    ipAddress: { type: String, required: true },
    userAgent: { type: String, required: true },
    deviceLocation: { type: String, required: false },
    isRevoked: { type: Boolean, default: false },
    lastAccess: { type: Date, required: true },
  },
  { timestamps: true }
);

export const UserSessionModel: Model<UserSessionDocument> = model<UserSessionDocument>("User_Session", UserSessionSchema);
