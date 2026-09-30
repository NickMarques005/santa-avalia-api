import { Types } from "mongoose";
import { PushDeviceModel } from "../models/pushDevice.model";

type UpsertDeviceInput = {
  userId: Types.ObjectId;
  token: string;
  deviceName: string;
  deviceType: "desktop" | "mobile";
  userAgent: string;
};

/**
 * Upsert por token (índice único). Se o token já existia para OUTRO usuário
 * (mesmo navegador, troca de conta), `$set: { userId }` reatribui o dono —
 * o usuário anterior deixa de receber push nesse navegador.
 */
export const upsertDevice = async ({ userId, token, deviceName, deviceType, userAgent }: UpsertDeviceInput) => {
  return PushDeviceModel.findOneAndUpdate(
    { token },
    {
      $set: {
        userId,
        deviceName,
        deviceType,
        userAgent,
        isActive: true,
        failureCount: 0,
        lastSeenAt: new Date(),
      },
      $setOnInsert: { token, platform: "web", lastSuccessAt: null },
    },
    { upsert: true, new: true },
  ).lean();
};

export const listByUser = async (userId: Types.ObjectId) => {
  return PushDeviceModel.find({ userId, isActive: true }).sort({ lastSeenAt: -1 }).lean();
};

export const listActiveByUser = async (userId: Types.ObjectId) => {
  return PushDeviceModel.find({ userId, isActive: true }).select({ token: 1 }).lean();
};

/** Remove só se o dispositivo for do usuário (evita que alguém desative o token de outro). */
export const deleteByIdForUser = async (id: string, userId: Types.ObjectId) => {
  if (!Types.ObjectId.isValid(id)) return null;
  return PushDeviceModel.findOneAndDelete({ _id: new Types.ObjectId(id), userId }).lean();
};

export const deleteByTokenForUser = async (token: string, userId: Types.ObjectId) => {
  return PushDeviceModel.findOneAndDelete({ token, userId }).lean();
};

/** Token inválido/expirado no FCM — desativa (não apaga, mantém rastro até o TTL). */
export const deactivateTokens = async (tokens: string[]) => {
  if (tokens.length === 0) return;
  await PushDeviceModel.updateMany({ token: { $in: tokens } }, { $set: { isActive: false } });
};

export const markSuccess = async (tokens: string[]) => {
  if (tokens.length === 0) return;
  await PushDeviceModel.updateMany(
    { token: { $in: tokens } },
    { $set: { failureCount: 0, lastSuccessAt: new Date() } },
  );
};

export const incrementFailure = async (tokens: string[]) => {
  if (tokens.length === 0) return;
  await PushDeviceModel.updateMany({ token: { $in: tokens } }, { $inc: { failureCount: 1 } });
};
