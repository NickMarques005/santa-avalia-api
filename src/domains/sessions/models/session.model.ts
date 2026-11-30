import { Model, Schema, model } from "mongoose";
import { UserSessionDocument } from "@domains/sessions/models/session.model.types";

const UserSessionSchema = new Schema<UserSessionDocument>(
  {
    uid: { type: String, required: true, index: true }, // Firebase UID do usuário
    sessionId: { type: String, required: true, unique: true }, // UUID único por sessão
    ipAddress: { type: String, required: true },
    userAgent: { type: String, required: true },
    deviceLocation: { type: String, required: false },
    lastAccess: { type: Date, required: true },
    // Fim da validade do cookie de sessão; o TTL do Mongo apaga o documento sozinho (expireAfterSeconds: 0).
    expiresAt: { type: Date, required: true, index: { expireAfterSeconds: 0 } },
  },
  { timestamps: true }
);

export const UserSessionModel: Model<UserSessionDocument> = model<UserSessionDocument>("User_Session", UserSessionSchema);
