import mongoose, { Schema, Model } from "mongoose";
import { PushDeviceDocument } from "@domains/pushDevices/models/pushDevice.model.types";

// Tokens FCM inativos por ~270 dias expiram no lado do Google — o TTL abaixo
// limpa o documento no mesmo prazo (lastSeenAt é renovado a cada registro).
const PUSH_DEVICE_TTL_SECONDS = 270 * 24 * 60 * 60;

const PushDeviceSchema = new Schema<PushDeviceDocument>(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    token: { type: String, required: true },
    platform: { type: String, enum: ["web"], default: "web", required: true },
    deviceName: { type: String, required: true },
    deviceType: { type: String, enum: ["desktop", "mobile"], required: true },
    userAgent: { type: String, default: "" },
    isActive: { type: Boolean, default: true, required: true },
    failureCount: { type: Number, default: 0, required: true },
    lastSeenAt: { type: Date, default: () => new Date(), required: true },
    lastSuccessAt: { type: Date, default: null },
  },
  { timestamps: true },
);

PushDeviceSchema.index({ token: 1 }, { unique: true });
PushDeviceSchema.index({ userId: 1, isActive: 1 });
PushDeviceSchema.index({ lastSeenAt: 1 }, { expireAfterSeconds: PUSH_DEVICE_TTL_SECONDS });

export const PushDeviceModel: Model<PushDeviceDocument> =
  mongoose.model<PushDeviceDocument>("Push_Devices", PushDeviceSchema);
