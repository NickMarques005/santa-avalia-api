import { Types } from "mongoose";
import { FormGlobalSettingsModel } from "../models/formGlobalSettings.model";
import { IFormGlobalSettings } from "@app-types/models/formGlobalSettings.model.types";

const DEFAULTS: Omit<IFormGlobalSettings, "userId"> = {
  autoVersioningEnabled: true,
  defaultQuestionsRequired: false,
  confirmBeforeDeleteQuestion: false,
  formSessionOnExit: "ask",
  defaultThemeColor: null,
  defaultShowQuestionNumbers: true,
  defaultOneQuestionPerPage: false,
  defaultScoringMode: "none",
  defaultMaxScore: 10,
  defaultSubmissionMode: "singleWithRevision",
  defaultConfirmationMessage: "",
  defaultNotifyOnSubmission: true,
};

/** Auto-provisiona com defaults no primeiro acesso — `$setOnInsert` + upsert, sem branch explícito de "criar se não existe" (mesmo padrão de `ActivityLastSeenModel`). */
export const getOrCreate = async (userId: Types.ObjectId) => {
  return FormGlobalSettingsModel.findOneAndUpdate(
    { userId },
    { $setOnInsert: { userId, ...DEFAULTS } },
    { upsert: true, new: true },
  ).lean();
};

export const updatePartial = async (
  userId: Types.ObjectId,
  updates: Partial<typeof DEFAULTS>,
) => {
  // Defaults só pros campos que `updates` NÃO está tocando — um campo não pode
  // aparecer em `$set` e `$setOnInsert` ao mesmo tempo (Mongo rejeita como conflito).
  const remainingDefaults = Object.fromEntries(
    Object.entries(DEFAULTS).filter(([key]) => !(key in updates)),
  );

  return FormGlobalSettingsModel.findOneAndUpdate(
    { userId },
    { $set: updates, $setOnInsert: { userId, ...remainingDefaults } },
    { upsert: true, new: true },
  ).lean();
};

export const findByUserId = async (userId: Types.ObjectId) => {
  return FormGlobalSettingsModel.findOne({ userId }).lean();
};
