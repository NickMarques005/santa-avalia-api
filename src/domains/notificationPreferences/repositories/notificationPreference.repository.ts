import { Types } from "mongoose";
import { NotificationPreferenceModel } from "../models/notificationPreference.model";

/**
 * Auto-provisiona no primeiro acesso: `setDefaultsOnInsert` aplica os defaults do schema
 * (matriz categoria × canal) e `$setOnInsert: { userId }` cria o vínculo — sem branch de "criar se não existe".
 */
export const getOrCreate = async (userId: Types.ObjectId) => {
  return NotificationPreferenceModel.findOneAndUpdate(
    { userId },
    { $setOnInsert: { userId } },
    { upsert: true, new: true, setDefaultsOnInsert: true },
  ).lean();
};

/**
 * `updates` vem em caminhos pontuados (`"categories.event.push": false`, `"pushEnabled": true`)
 * para atualizar só o que mudou sem sobrescrever o resto da matriz.
 */
export const updatePartial = async (userId: Types.ObjectId, updates: Record<string, boolean>) => {
  return NotificationPreferenceModel.findOneAndUpdate(
    { userId },
    { $set: updates, $setOnInsert: { userId } },
    { upsert: true, new: true, setDefaultsOnInsert: true },
  ).lean();
};

/** Leitura sem criar documento — usada no caminho quente do worker de notificações. */
export const findByUserId = async (userId: Types.ObjectId) => {
  return NotificationPreferenceModel.findOne({ userId }).lean();
};
